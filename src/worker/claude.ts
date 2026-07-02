import Anthropic from "@anthropic-ai/sdk";
import type { Effort } from "../shared/models";
import { getModelInfo } from "../shared/models";

const MAX_TOKENS = 32000;
const HAIKU_MAX_TOKENS = 16000;

/** Haiku 4.5 は effort 非対応のため budget_tokens に対応付ける */
const BUDGET_BY_EFFORT: Record<Effort, number> = {
  low: 2048,
  medium: 4096,
  high: 8192,
  xhigh: 8192,
  max: 8192,
};

export function createClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey });
}

export interface GenerationConfig {
  model: string;
  thinking: boolean;
  effort: Effort;
}

/**
 * モデルごとの API 仕様差を吸収して Messages API のパラメータを組み立てる。
 * - Fable 5: thinking は常時有効(パラメータ省略)
 * - Opus 4.6+/Sonnet 4.6+: adaptive / disabled
 * - Haiku 4.5: enabled + budget_tokens、effort 非対応
 */
export function buildModelParams(config: GenerationConfig): {
  model: string;
  max_tokens: number;
  thinking?: Anthropic.ThinkingConfigParam;
  output_config?: { effort: Effort };
} {
  const info = getModelInfo(config.model);
  if (!info) {
    throw new Error(`Unsupported model: ${config.model}`);
  }

  const params: ReturnType<typeof buildModelParams> = {
    model: info.id,
    max_tokens: info.thinking === "budget" ? HAIKU_MAX_TOKENS : MAX_TOKENS,
  };

  if (info.thinking === "adaptive") {
    params.thinking = config.thinking
      ? { type: "adaptive", display: "summarized" }
      : { type: "disabled" };
  } else if (info.thinking === "budget" && config.thinking) {
    params.thinking = {
      type: "enabled",
      budget_tokens: BUDGET_BY_EFFORT[config.effort],
    };
  }

  if (info.efforts.includes(config.effort)) {
    params.output_config = { effort: config.effort };
  }

  return params;
}

export function buildSystemPrompt(knowledgeDocs: string[]): string | undefined {
  if (knowledgeDocs.length === 0) return undefined;
  const sections = knowledgeDocs
    .map((doc) => `<knowledge>\n${doc}\n</knowledge>`)
    .join("\n\n");
  return `以下のナレッジを参照して回答してください。\n\n${sections}`;
}

/** API エラーをユーザー向けメッセージへ変換する */
export function describeApiError(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return "Claude API への接続がタイムアウトしました。";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Claude API への接続に失敗しました。ネットワークを確認してください。";
  }
  if (error instanceof Anthropic.APIError) {
    if (error.status === 429) {
      return "レート制限に達しました。しばらく待ってから再試行してください。";
    }
    if (error.status === 401) {
      return "API キーが無効です。ANTHROPIC_API_KEY の設定を確認してください。";
    }
    if (error.status === 529) {
      return "Claude API が混雑しています。しばらく待ってから再試行してください。";
    }
    if (error.status >= 500) {
      return "Claude API でエラーが発生しました。再試行してください。";
    }
    return `リクエストエラー: ${error.message}`;
  }
  return "予期しないエラーが発生しました。";
}
