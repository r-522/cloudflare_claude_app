// チャット画面(SSE ストリーミング表示・思考の要約の折りたたみ・履歴は localStorage)
import { ApiError, apiFetch } from "../api";
import { payloadFromSettings, wireGenControls } from "../controls";
import { el, must } from "../dom";
import { knowledgeItems, onKnowledgeChange, selectedKnowledge } from "../knowledgeState";
import { readSSEStream } from "../sse";
import {
  clearHistory,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
  type StoredMessage,
} from "../store";

interface ThinkingUI {
  details: HTMLDetailsElement;
  body: HTMLDivElement;
}

export function initChatView(): void {
  const log = must<HTMLDivElement>("chat-log");
  const form = must<HTMLFormElement>("chat-form");
  const input = must<HTMLTextAreaElement>("chat-input");
  const sendBtn = must<HTMLButtonElement>("chat-send");
  const stopBtn = must<HTMLButtonElement>("chat-stop");
  const clearBtn = must<HTMLButtonElement>("chat-clear");
  const errorEl = must<HTMLParagraphElement>("chat-error");
  const knowledgeNamesEl = must<HTMLSpanElement>("chat-knowledge-names");

  let history: StoredMessage[] = loadHistory();
  let streaming = false;
  let abortController: AbortController | null = null;

  const controls = wireGenControls({
    modelSelect: must<HTMLSelectElement>("chat-model"),
    effortSelect: must<HTMLSelectElement>("chat-effort"),
    thinkingCheckbox: must<HTMLInputElement>("chat-thinking"),
    thinkingNote: must<HTMLSpanElement>("chat-thinking-note"),
    initial: loadSettings(),
    onChange: saveSettings,
  });

  renderAll();
  updateKnowledgeLine();
  onKnowledgeChange(updateKnowledgeLine);

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void send();
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      void send();
    }
  });
  stopBtn.addEventListener("click", () => abortController?.abort());
  clearBtn.addEventListener("click", () => {
    if (history.length === 0 || streaming) return;
    if (!confirm("会話履歴を削除しますか?")) return;
    history = [];
    clearHistory();
    renderAll();
  });

  function updateKnowledgeLine(): void {
    const names = selectedKnowledge();
    if (names.length === 0) {
      knowledgeNamesEl.textContent = "なし";
      return;
    }
    const items = knowledgeItems();
    knowledgeNamesEl.textContent = names
      .map((n) => items.find((k) => k.name === n)?.title ?? n)
      .join("、");
  }

  function renderAll(): void {
    log.innerHTML = "";
    for (const message of history) log.append(renderMessage(message));
    scrollToBottom(true);
  }

  function renderMessage(message: StoredMessage): HTMLElement {
    const wrap = el("article", `msg msg-${message.role}`);
    wrap.append(el("p", "msg-role", message.role === "user" ? "あなた" : "Claude"));
    if (message.thinking) {
      const thinking = createThinkingUI();
      thinking.body.textContent = message.thinking;
      wrap.append(thinking.details);
    }
    wrap.append(el("div", "msg-body", message.content));
    if (message.note) wrap.append(el("p", "msg-note", `※ ${message.note}`));
    return wrap;
  }

  // 思考の要約は折りたたみ UI(details)で表示する
  function createThinkingUI(): ThinkingUI {
    const details = document.createElement("details");
    details.className = "msg-thinking";
    const body = el("div", "msg-thinking-body");
    details.append(el("summary", undefined, "思考の要約"), body);
    return { details, body };
  }

  function scrollToBottom(force = false): void {
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    if (force || nearBottom) log.scrollTop = log.scrollHeight;
  }

  function setStreaming(on: boolean): void {
    streaming = on;
    sendBtn.disabled = on;
    input.disabled = on;
    stopBtn.hidden = !on;
    clearBtn.disabled = on;
  }

  function showError(message: string): void {
    errorEl.textContent = `エラー: ${message}`;
    errorEl.hidden = false;
  }

  async function send(): Promise<void> {
    if (streaming) return;
    const text = input.value.trim();
    if (!text) return;
    errorEl.hidden = true;

    const userMessage: StoredMessage = { role: "user", content: text };
    history.push(userMessage);
    saveHistory(history);
    log.append(renderMessage(userMessage));
    input.value = "";

    // ストリーミング表示用の要素
    const assistant: StoredMessage = { role: "assistant", content: "" };
    const wrap = el("article", "msg msg-assistant streaming");
    wrap.append(el("p", "msg-role", "Claude"));
    const body = el("div", "msg-body");
    wrap.append(body);
    log.append(wrap);
    scrollToBottom(true);
    let thinkingUI: ThinkingUI | null = null;

    // 高頻度のデルタ描画は requestAnimationFrame でまとめる
    let flushScheduled = false;
    const flush = () => {
      flushScheduled = false;
      if (thinkingUI) thinkingUI.body.textContent = assistant.thinking ?? "";
      body.textContent = assistant.content;
      scrollToBottom();
    };
    const scheduleFlush = () => {
      if (!flushScheduled) {
        flushScheduled = true;
        requestAnimationFrame(flush);
      }
    };

    setStreaming(true);
    abortController = new AbortController();
    let stopReason: string | null = null;
    let streamError: string | null = null;
    let aborted = false;

    try {
      const payload = {
        ...payloadFromSettings(controls.getSettings()),
        knowledge: selectedKnowledge(),
        // 会話履歴はリクエスト毎に全件送信する(サーバーには保存しない)
        messages: history
          .filter((m) => m.content !== "")
          .map((m) => ({ role: m.role, content: m.content })),
      };
      const res = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: abortController.signal,
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !contentType.includes("text/event-stream")) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `HTTP ${res.status}`);
      }
      await readSSEStream(res, (event, data) => {
        if (event === "thinking") {
          const delta = JSON.parse(data) as { text: string };
          if (!thinkingUI) {
            thinkingUI = createThinkingUI();
            thinkingUI.details.open = true; // ストリーミング中は開いておき、本文が始まったら畳む
            wrap.insertBefore(thinkingUI.details, body);
          }
          assistant.thinking = (assistant.thinking ?? "") + delta.text;
          scheduleFlush();
        } else if (event === "text") {
          const delta = JSON.parse(data) as { text: string };
          if (assistant.content === "" && thinkingUI) thinkingUI.details.open = false;
          assistant.content += delta.text;
          scheduleFlush();
        } else if (event === "done") {
          stopReason = (JSON.parse(data) as { stopReason: string | null }).stopReason;
        } else if (event === "error") {
          streamError = (JSON.parse(data) as { message: string }).message;
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        aborted = true;
      } else if (err instanceof ApiError && err.status === 401) {
        // ログイン画面へ切り替え済み。ここでは何もしない
      } else {
        streamError = err instanceof Error ? err.message : String(err);
      }
    } finally {
      abortController = null;
      setStreaming(false);
    }

    flush();
    wrap.classList.remove("streaming");

    if (stopReason === "refusal") {
      // 安全分類器による拒否は HTTP 200 + stop_reason: "refusal" で返る
      if (assistant.content === "") assistant.content = "(応答が拒否されました)";
      assistant.note = "応答が拒否されました(安全性分類による停止)";
    } else if (stopReason === "max_tokens") {
      assistant.note = "最大トークン数に達したため途中で終了しました";
    } else if (aborted) {
      assistant.note = "中止しました";
    }

    if (assistant.content !== "" || assistant.thinking) {
      if (assistant.note) wrap.append(el("p", "msg-note", `※ ${assistant.note}`));
      history.push(assistant);
      saveHistory(history);
    } else {
      wrap.remove(); // 何も受信できなかった場合は表示ごと取り消す
    }

    if (streamError) showError(streamError);
    input.focus();
  }
}
