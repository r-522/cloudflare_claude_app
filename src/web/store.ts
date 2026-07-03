// ブラウザ側の保存(会話履歴・生成設定・ナレッジ選択はすべて localStorage に保持する)
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL_ID,
  coerceEffort,
  getModel,
  type EffortLevel,
} from "../shared/models";

const KEY_HISTORY = "cc.chat.history.v1";
const KEY_SETTINGS = "cc.gen.settings.v1";
const KEY_KNOWLEDGE = "cc.knowledge.selection.v1";

export interface StoredMessage {
  role: "user" | "assistant";
  content: string;
  thinking?: string; // 思考の要約(表示用。API へは送らない)
  note?: string; // refusal / max_tokens / 中止 などの付記
}

export interface GenSettings {
  model: string;
  effort: EffortLevel;
  thinking: boolean;
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 容量超過などは無視する(動作継続を優先)
  }
}

export function loadHistory(): StoredMessage[] {
  const data = read<StoredMessage[]>(KEY_HISTORY);
  if (!Array.isArray(data)) return [];
  return data.filter(
    (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
  );
}

export function saveHistory(history: StoredMessage[]): void {
  write(KEY_HISTORY, history);
}

export function clearHistory(): void {
  localStorage.removeItem(KEY_HISTORY);
}

export function loadSettings(): GenSettings {
  const data = read<Partial<GenSettings>>(KEY_SETTINGS);
  const model =
    getModel(typeof data?.model === "string" ? data.model : "") ?? getModel(DEFAULT_MODEL_ID);
  if (!model) throw new Error("モデル定義が見つかりません");
  return {
    model: model.id,
    effort: coerceEffort(model, typeof data?.effort === "string" ? data.effort : undefined) ?? DEFAULT_EFFORT,
    thinking: data?.thinking !== false,
  };
}

export function saveSettings(settings: GenSettings): void {
  write(KEY_SETTINGS, settings);
}

export function loadKnowledgeSelection(): string[] {
  const data = read<string[]>(KEY_KNOWLEDGE);
  if (!Array.isArray(data)) return [];
  return data.filter((n): n is string => typeof n === "string");
}

export function saveKnowledgeSelection(names: string[]): void {
  write(KEY_KNOWLEDGE, names);
}
