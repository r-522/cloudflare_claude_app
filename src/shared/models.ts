export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/**
 * thinking の指定方法(モデルにより API 仕様が異なる)
 * - always_on: 常時有効。thinking パラメータは送らない(Fable 5)
 * - adaptive:  { type: "adaptive" } / { type: "disabled" } で切替
 * - budget:    { type: "enabled", budget_tokens } で有効化(Haiku 4.5)
 */
export type ThinkingMode = "always_on" | "adaptive" | "budget";

export interface ModelInfo {
  id: string;
  label: string;
  thinking: ThinkingMode;
  efforts: readonly Effort[];
}

export const MODELS: readonly ModelInfo[] = [
  {
    id: "claude-fable-5",
    label: "Claude Fable 5",
    thinking: "always_on",
    efforts: EFFORTS,
  },
  {
    id: "claude-opus-4-8",
    label: "Claude Opus 4.8",
    thinking: "adaptive",
    efforts: EFFORTS,
  },
  {
    id: "claude-opus-4-7",
    label: "Claude Opus 4.7",
    thinking: "adaptive",
    efforts: EFFORTS,
  },
  {
    id: "claude-opus-4-6",
    label: "Claude Opus 4.6",
    thinking: "adaptive",
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "claude-sonnet-5",
    label: "Claude Sonnet 5",
    thinking: "adaptive",
    efforts: EFFORTS,
  },
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    thinking: "adaptive",
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "claude-haiku-4-5",
    label: "Claude Haiku 4.5",
    thinking: "budget",
    efforts: [],
  },
] as const;

export const DEFAULT_MODEL = "claude-opus-4-8";
export const DEFAULT_EFFORT: Effort = "high";

export function getModelInfo(id: string): ModelInfo | undefined {
  return MODELS.find((m) => m.id === id);
}

export function isValidModel(id: string): boolean {
  return MODELS.some((m) => m.id === id);
}

export function isValidEffort(value: string): value is Effort {
  return (EFFORTS as readonly string[]).includes(value);
}
