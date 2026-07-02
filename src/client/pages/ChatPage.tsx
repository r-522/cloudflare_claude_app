import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, streamChat } from "../api";
import { Markdown } from "../components/Markdown";
import {
  ModelControls,
  type GenerationSettings,
} from "../components/ModelControls";
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  isValidEffort,
  isValidModel,
} from "../../shared/models";
import type {
  ChatMessage,
  Conversation,
  KnowledgeEntry,
} from "../../shared/types";

interface StreamingState {
  thinking: string;
  text: string;
}

function parseKnowledgeSelection(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

export default function ChatPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [gen, setGen] = useState<GenerationSettings>({
    model: DEFAULT_MODEL,
    thinking: true,
    effort: DEFAULT_EFFORT,
  });
  const [knowledge, setKnowledge] = useState<KnowledgeEntry[]>([]);
  const [selectedKnowledge, setSelectedKnowledge] = useState<string[]>([]);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [streaming, setStreaming] = useState<StreamingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  // 新規会話の送信直後は effect によるメッセージ再取得をスキップする(二重表示防止)
  const skipNextLoadRef = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const genRef = useRef(gen);
  genRef.current = gen;
  const selectedKnowledgeRef = useRef(selectedKnowledge);
  selectedKnowledgeRef.current = selectedKnowledge;

  // 初期ロード:会話一覧・ナレッジ一覧・保存済み設定
  useEffect(() => {
    void api
      .listConversations()
      .then(setConversations)
      .catch(() => {});
    void api
      .listKnowledge()
      .then(setKnowledge)
      .catch(() => {});
    void api
      .getSettings()
      .then((settings) => {
        setGen((prev) => ({
          model:
            settings.defaultModel && isValidModel(settings.defaultModel)
              ? settings.defaultModel
              : prev.model,
          thinking:
            settings.defaultThinking !== undefined
              ? settings.defaultThinking === "true"
              : prev.thinking,
          effort:
            settings.defaultEffort && isValidEffort(settings.defaultEffort)
              ? settings.defaultEffort
              : prev.effort,
        }));
        setSelectedKnowledge(
          parseKnowledgeSelection(settings.knowledgeSelection),
        );
      })
      .catch(() => {})
      .finally(() => setSettingsLoaded(true));
  }, []);

  // 会話切替時にメッセージを読み込む
  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    if (skipNextLoadRef.current === activeId) {
      skipNextLoadRef.current = null;
      return;
    }
    let cancelled = false;
    void api
      .listMessages(activeId)
      .then((list) => {
        if (!cancelled) setMessages(list);
      })
      .catch(() => {
        if (!cancelled) setError("メッセージの取得に失敗しました。");
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  // 自動スクロール(ユーザーが上へスクロール中は追従しない)
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, streaming]);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }, []);

  const persistGen = useCallback((next: GenerationSettings) => {
    setGen(next);
    void api
      .saveSettings({
        defaultModel: next.model,
        defaultThinking: String(next.thinking),
        defaultEffort: next.effort,
      })
      .catch(() => {});
  }, []);

  const persistKnowledgeSelection = useCallback((names: string[]) => {
    setSelectedKnowledge(names);
    void api
      .saveSettings({ knowledgeSelection: JSON.stringify(names) })
      .catch(() => {});
  }, []);

  const runStream = useCallback(async (conversationId: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setStreaming({ thinking: "", text: "" });
    stickToBottomRef.current = true;

    const acc = { thinking: "", text: "" };
    let streamError: string | null = null;

    await streamChat(
      {
        conversationId,
        model: genRef.current.model,
        thinking: genRef.current.thinking,
        effort: genRef.current.effort,
        knowledge: selectedKnowledgeRef.current,
      },
      {
        onThinking: (text) => {
          acc.thinking += text;
          setStreaming({ ...acc });
        },
        onText: (text) => {
          acc.text += text;
          setStreaming({ ...acc });
        },
        onDone: () => {},
        onError: (message) => {
          streamError = message;
        },
      },
      controller.signal,
    );

    abortRef.current = null;
    if (streamError) setError(streamError);

    if (acc.text.trim()) {
      try {
        const saved = await api.createMessage(conversationId, {
          role: "assistant",
          content: acc.text,
          model: genRef.current.model,
        });
        setMessages((prev) => [...prev, saved]);
        setConversations(await api.listConversations());
      } catch {
        setError("応答の保存に失敗しました。");
      }
    }
    setStreaming(null);
  }, []);

  const send = useCallback(async () => {
    const content = input.trim();
    if (!content || streaming) return;
    setError(null);
    setInput("");

    let conversationId = activeId;
    try {
      if (!conversationId) {
        const conv = await api.createConversation();
        conversationId = conv.id;
        skipNextLoadRef.current = conv.id;
        setActiveId(conv.id);
        setConversations((prev) => [conv, ...prev]);
      }
      const saved = await api.createMessage(conversationId, {
        role: "user",
        content,
      });
      setMessages((prev) => [...prev, saved]);
      setConversations(await api.listConversations());
    } catch (e) {
      setError(e instanceof Error ? e.message : "送信に失敗しました。");
      setInput(content);
      return;
    }
    await runStream(conversationId);
  }, [input, streaming, activeId, runStream]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const regenerate = useCallback(async () => {
    if (!activeId || streaming) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;
    try {
      await api.deleteMessage(activeId, last.id);
      setMessages((prev) => prev.slice(0, -1));
    } catch {
      setError("再生成の準備に失敗しました。");
      return;
    }
    await runStream(activeId);
  }, [activeId, streaming, messages, runStream]);

  const copyMessage = useCallback((content: string) => {
    void navigator.clipboard.writeText(content);
  }, []);

  const newConversation = useCallback(() => {
    if (streaming) return;
    setActiveId(null);
    setMessages([]);
    setSidebarOpen(false);
  }, [streaming]);

  const deleteConversation = useCallback(
    async (id: string) => {
      if (!window.confirm("この会話を削除しますか?")) return;
      try {
        await api.deleteConversation(id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeId === id) {
          setActiveId(null);
          setMessages([]);
        }
      } catch {
        setError("会話の削除に失敗しました。");
      }
    },
    [activeId],
  );

  const canRegenerate = useMemo(
    () =>
      !streaming &&
      messages.length > 0 &&
      messages[messages.length - 1].role === "assistant",
    [streaming, messages],
  );

  const knowledgeLabel = useMemo(() => {
    if (selectedKnowledge.length === 0) return "なし";
    return `${selectedKnowledge.length}件選択中`;
  }, [selectedKnowledge]);

  return (
    <div className="chat-layout">
      <aside className={`chat-sidebar${sidebarOpen ? " open" : ""}`}>
        <div className="chat-sidebar-header">
          <button type="button" className="btn" onClick={newConversation}>
            + 新しいチャット
          </button>
        </div>
        <div className="conversation-list">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className={`conversation-item${conv.id === activeId ? " active" : ""}`}
              onClick={() => {
                if (!streaming) {
                  setActiveId(conv.id);
                  setSidebarOpen(false);
                }
              }}
            >
              <span className="conversation-title">{conv.title}</span>
              <button
                type="button"
                className="conversation-delete"
                aria-label="削除"
                onClick={(e) => {
                  e.stopPropagation();
                  void deleteConversation(conv.id);
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      </aside>

      <div className="chat-main">
        <div className="chat-toolbar">
          <button
            type="button"
            className="btn btn-sm sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
          >
            履歴
          </button>
          <ModelControls
            value={gen}
            onChange={persistGen}
            disabled={!settingsLoaded || streaming !== null}
          />
          <div className="chat-toolbar-group knowledge-picker">
            <span className="chat-toolbar-label">Knowledge</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setKnowledgeOpen((v) => !v)}
            >
              {knowledgeLabel}
            </button>
            {knowledgeOpen && (
              <div className="knowledge-popover">
                {knowledge.length === 0 && (
                  <div className="empty-state">ナレッジがありません</div>
                )}
                {knowledge.map((entry) => (
                  <label key={entry.name} className="knowledge-popover-item">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={selectedKnowledge.includes(entry.name)}
                      onChange={(e) => {
                        persistKnowledgeSelection(
                          e.target.checked
                            ? [...selectedKnowledge, entry.name]
                            : selectedKnowledge.filter((n) => n !== entry.name),
                        );
                      }}
                    />
                    {entry.title}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="message-list" ref={listRef} onScroll={handleScroll}>
          <div className="message-list-inner">
            {messages.length === 0 && !streaming && (
              <div className="empty-state">
                メッセージを入力して会話を開始してください
              </div>
            )}
            {messages.map((message) => (
              <div key={message.id} className={`message ${message.role}`}>
                <div className="message-meta">
                  <span className="message-role">
                    {message.role === "user" ? "あなた" : "Claude"}
                  </span>
                  {message.model && <span>{message.model}</span>}
                </div>
                <div className="message-body">
                  {message.role === "assistant" ? (
                    <Markdown text={message.content} />
                  ) : (
                    message.content
                  )}
                </div>
                <div className="message-actions">
                  <button
                    type="button"
                    className="message-action"
                    onClick={() => copyMessage(message.content)}
                  >
                    コピー
                  </button>
                  {canRegenerate &&
                    message.id === messages[messages.length - 1].id &&
                    message.role === "assistant" && (
                      <button
                        type="button"
                        className="message-action"
                        onClick={() => void regenerate()}
                      >
                        再生成
                      </button>
                    )}
                </div>
              </div>
            ))}
            {streaming && (
              <div className="message assistant">
                <div className="message-meta">
                  <span className="message-role">Claude</span>
                  <span>{gen.model}</span>
                </div>
                {streaming.thinking && (
                  <details className="thinking-block" open>
                    <summary>Thinking</summary>
                    <div className="thinking-content">{streaming.thinking}</div>
                  </details>
                )}
                <div className="message-body streaming-cursor">
                  <Markdown text={streaming.text} />
                </div>
              </div>
            )}
            {error && <div className="error-banner">{error}</div>}
          </div>
        </div>

        <div className="chat-input-area">
          <div className="chat-input-inner">
            <textarea
              className="textarea chat-input"
              placeholder="メッセージを入力(Shift+Enter で改行)"
              value={input}
              rows={2}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {streaming ? (
              <button type="button" className="btn" onClick={stop}>
                停止
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!input.trim()}
                onClick={() => void send()}
              >
                送信
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
