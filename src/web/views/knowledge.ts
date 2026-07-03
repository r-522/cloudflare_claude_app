// ナレッジ選択画面(一覧・内容プレビュー・複数選択。読み取り機能のみ)
import { ApiError, apiJson } from "../api";
import { el, must } from "../dom";
import {
  knowledgeItems,
  onKnowledgeChange,
  refreshKnowledge,
  selectedKnowledge,
  setSelection,
} from "../knowledgeState";

export interface KnowledgeView {
  onShow(): void;
}

export function initKnowledgeView(): KnowledgeView {
  const listEl = must<HTMLDivElement>("knowledge-list");
  const previewCache = new Map<string, string>();
  const openPreviews = new Set<string>();

  onKnowledgeChange(render);
  render();

  function render(): void {
    const items = knowledgeItems();
    const selected = new Set(selectedKnowledge());
    listEl.innerHTML = "";
    if (items.length === 0) {
      listEl.append(
        el(
          "p",
          "list-empty",
          "ナレッジがありません。knowledge/ ディレクトリに .md ファイルを追加して再デプロイしてください。",
        ),
      );
      return;
    }
    for (const item of items) {
      const wrap = el("article", "knowledge-item");
      const head = el("div", "k-head");

      const label = el("label", "k-select");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.has(item.name);
      checkbox.addEventListener("change", () => {
        const current = new Set(selectedKnowledge());
        if (checkbox.checked) current.add(item.name);
        else current.delete(item.name);
        setSelection([...current]);
      });
      label.append(checkbox, el("span", "k-title", item.title));
      head.append(label);
      head.append(el("span", "k-meta", `${item.name}.md ・ ${item.chars.toLocaleString()}文字`));

      const previewBtn = el(
        "button",
        "btn btn-small",
        openPreviews.has(item.name) ? "閉じる" : "プレビュー",
      );
      previewBtn.type = "button";
      previewBtn.addEventListener("click", () => void togglePreview(item.name));
      head.append(previewBtn);

      wrap.append(head);
      if (openPreviews.has(item.name) && previewCache.has(item.name)) {
        const pre = el("pre", "k-preview");
        pre.textContent = previewCache.get(item.name) ?? "";
        wrap.append(pre);
      }
      listEl.append(wrap);
    }
  }

  async function togglePreview(name: string): Promise<void> {
    if (openPreviews.has(name)) {
      openPreviews.delete(name);
      render();
      return;
    }
    if (!previewCache.has(name)) {
      try {
        const data = await apiJson<{ content: string }>(
          `/api/knowledge/${encodeURIComponent(name)}`,
        );
        previewCache.set(name, data.content);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) {
          alert(`プレビューの取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
    }
    openPreviews.add(name);
    render();
  }

  return {
    onShow() {
      refreshKnowledge().catch(() => {
        // 取得失敗時は現状の一覧のまま(401 はハンドラ側でログイン画面へ)
      });
    },
  };
}
