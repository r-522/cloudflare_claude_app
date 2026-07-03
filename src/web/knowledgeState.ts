// ナレッジ一覧(サーバー取得)と選択状態の共有ストア
import { apiJson } from "./api";
import { loadKnowledgeSelection, saveKnowledgeSelection } from "./store";

export interface KnowledgeMeta {
  name: string;
  title: string;
  chars: number;
}

let items: KnowledgeMeta[] = [];
let selection: string[] = loadKnowledgeSelection();
const listeners = new Set<() => void>();

export async function refreshKnowledge(): Promise<KnowledgeMeta[]> {
  const data = await apiJson<{ items: KnowledgeMeta[] }>("/api/knowledge");
  items = data.items;
  // 再デプロイで存在しなくなったナレッジを選択から取り除く
  const valid = selection.filter((n) => items.some((k) => k.name === n));
  if (valid.length !== selection.length) {
    setSelection(valid);
  } else {
    notify();
  }
  return items;
}

export function knowledgeItems(): KnowledgeMeta[] {
  return items;
}

export function selectedKnowledge(): string[] {
  return [...selection];
}

export function setSelection(names: string[]): void {
  selection = [...names];
  saveKnowledgeSelection(selection);
  notify();
}

export function onKnowledgeChange(listener: () => void): void {
  listeners.add(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}
