// 選択可能モデルの定義(フロントエンドと Worker で共有する)

export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";

// シンキング指定の種別
// - fixed-adaptive-summarized: 常時ON(OFF不可)。常に {type:"adaptive", display:"summarized"} を送る(Fable 5)
// - adaptive-summarized:       ON={type:"adaptive", display:"summarized"} / OFF={type:"disabled"}
// - adaptive:                  ON={type:"adaptive"} / OFF={type:"disabled"}
// - budget:                    ON={type:"enabled", budget_tokens:8192} / OFF={type:"disabled"}(Haiku 4.5)
export type ThinkingKind =
  | "fixed-adaptive-summarized"
  | "adaptive-summarized"
  | "adaptive"
  | "budget";

export interface ModelDef {
  id: string;
  label: string;
  efforts: readonly EffortLevel[] | null; // null = エフォート非対応(パラメータ自体を送らない)
  thinking: ThinkingKind;
  chatMaxTokens: number;
}

const EFFORTS_5: readonly EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
const EFFORTS_4: readonly EffortLevel[] = ["low", "medium", "high", "max"];

export const MODELS: readonly ModelDef[] = [
  { id: "claude-fable-5", label: "Fable 5", efforts: EFFORTS_5, thinking: "fixed-adaptive-summarized", chatMaxTokens: 64000 },
  { id: "claude-opus-4-8", label: "Opus 4.8", efforts: EFFORTS_5, thinking: "adaptive-summarized", chatMaxTokens: 64000 },
  { id: "claude-opus-4-7", label: "Opus 4.7", efforts: EFFORTS_5, thinking: "adaptive-summarized", chatMaxTokens: 64000 },
  { id: "claude-opus-4-6", label: "Opus 4.6", efforts: EFFORTS_4, thinking: "adaptive", chatMaxTokens: 64000 },
  { id: "claude-sonnet-5", label: "Sonnet 5", efforts: EFFORTS_5, thinking: "adaptive-summarized", chatMaxTokens: 64000 },
  { id: "claude-sonnet-4-6", label: "Sonnet 4.6", efforts: EFFORTS_4, thinking: "adaptive", chatMaxTokens: 64000 },
  { id: "claude-haiku-4-5", label: "Haiku 4.5", efforts: null, thinking: "budget", chatMaxTokens: 32000 },
];

export const DEFAULT_MODEL_ID = "claude-sonnet-5";
export const DEFAULT_EFFORT: EffortLevel = "high";
export const TASK_MAX_TOKENS = 16000;
export const HAIKU_THINKING_BUDGET_TOKENS = 8192; // 1024 以上かつ max_tokens 未満

export function getModel(id: string): ModelDef | undefined {
  return MODELS.find((m) => m.id === id);
}

// モデルに対して妥当なエフォートへ丸める(非対応モデルは undefined)
export function coerceEffort(model: ModelDef, effort: string | undefined | null): EffortLevel | undefined {
  if (!model.efforts) return undefined;
  if (effort && (model.efforts as readonly string[]).includes(effort)) return effort as EffortLevel;
  return DEFAULT_EFFORT;
}
