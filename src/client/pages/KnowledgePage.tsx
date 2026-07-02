import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Markdown } from "../components/Markdown";
import type { KnowledgeEntry } from "../../shared/types";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function KnowledgePage() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<{
    name: string;
    content: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .listKnowledge()
      .then(setEntries)
      .catch(() => setError("ナレッジ一覧の取得に失敗しました。"));
    void api
      .getSettings()
      .then((settings) => {
        try {
          const parsed: unknown = JSON.parse(
            settings.knowledgeSelection ?? "[]",
          );
          if (Array.isArray(parsed)) {
            setSelected(
              parsed.filter((v): v is string => typeof v === "string"),
            );
          }
        } catch {
          // 保存値が壊れている場合は未選択として扱う
        }
      })
      .catch(() => {});
  }, []);

  const toggleSelect = useCallback((name: string, checked: boolean) => {
    setSelected((prev) => {
      const next = checked ? [...prev, name] : prev.filter((n) => n !== name);
      void api
        .saveSettings({ knowledgeSelection: JSON.stringify(next) })
        .catch(() => {});
      return next;
    });
  }, []);

  const openPreview = useCallback((name: string) => {
    void api
      .readKnowledge(name)
      .then(setPreview)
      .catch(() => setError("ナレッジの読み込みに失敗しました。"));
  }, []);

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-header">
          <h1 className="page-title">Knowledge</h1>
          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
            選択したナレッジはチャットの System Prompt に結合されます
          </span>
        </div>
        {error && <div className="error-banner">{error}</div>}
        <div className="knowledge-layout">
          <div className="knowledge-list card">
            {entries.length === 0 ? (
              <div className="empty-state">
                ナレッジがありません。
                <br />
                リポジトリの knowledge/ フォルダに Markdown
                を追加してデプロイしてください。
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.name}
                  className={`knowledge-item${preview?.name === entry.name ? " active" : ""}`}
                  onClick={() => openPreview(entry.name)}
                >
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selected.includes(entry.name)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => toggleSelect(entry.name, e.target.checked)}
                  />
                  <div className="knowledge-item-title">
                    <div className="knowledge-item-name">{entry.title}</div>
                    <div className="knowledge-item-size">
                      {entry.name}.md ・ {formatSize(entry.size)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="knowledge-preview card">
            {preview ? (
              <Markdown text={preview.content} />
            ) : (
              <div className="empty-state">
                左の一覧からファイルを選択すると内容を表示します
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
