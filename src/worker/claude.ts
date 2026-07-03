// Claude API 呼び出しの組み立てとエラー変換(チャット・タスク実行で共用)
import Anthropic, { APIError } from "@anthropic-ai/sdk";
import {
  HAIKU_THINKING_BUDGET_TOKENS,
  getModel,
  type EffortLevel,
  type ModelDef,
} from "../shared/models";
import type { Env } from "./env";
import { KNOWLEDGE } from "./generated/knowledge-data";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// 設定不備をそのままユーザー向けメッセージとして伝えるためのエラー
export class ConfigError extends Error {}

export function createClient(env: Env): Anthropic {
  if (!env.ANTHROPIC_API_KEY) {
    throw new ConfigError(
      "ANTHROPIC_API_KEY シークレットが設定されていません(npx wrangler secret put ANTHROPIC_API_KEY)",
    );
  }
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

// ---- リクエスト検証 ---------------------------------------------------------

export interface GenerationConfig {
  model: ModelDef;
  effort?: EffortLevel;
  thinking: boolean;
  knowledgeNames: string[];
}

// model / effort / thinking / knowledge の検証(不正なら日本語メッセージを返す)
export function parseGenerationConfig(
  body: Record<string, unknown>,
): { ok: true; config: GenerationConfig } | { ok: false; error: string } {
  const model = getModel(typeof body.model === "string" ? body.model : "");
  if (!model) return { ok: false, error: "モデルの指定が不正です" };

  let effort: EffortLevel | undefined;
  if (model.efforts && typeof body.effort === "string" && body.effort !== "") {
    if (!(model.efforts as readonly string[]).includes(body.effort)) {
      return { ok: false, error: `${model.label} では指定できないエフォートです: ${body.effort}` };
    }
    effort = body.effort as EffortLevel;
  }
  // エフォート非対応モデル(Haiku 4.5)には effort パラメータ自体を送らない

  const thinking = body.thinking !== false;

  const knowledgeNames: string[] = [];
  if (body.knowledge !== undefined) {
    if (!Array.isArray(body.knowledge)) return { ok: false, error: "ナレッジの指定が不正です" };
    for (const n of body.knowledge) {
      if (typeof n !== "string") return { ok: false, error: "ナレッジの指定が不正です" };
      if (!KNOWLEDGE.some((k) => k.name === n)) {
        return { ok: false, error: `存在しないナレッジです: ${n}` };
      }
      if (!knowledgeNames.includes(n)) knowledgeNames.push(n);
    }
  }

  return { ok: true, config: { model, effort, thinking, knowledgeNames } };
}

// ---- リクエストパラメータの組み立て -----------------------------------------

type ThinkingParam =
  | { type: "adaptive"; display?: "summarized" }
  | { type: "enabled"; budget_tokens: number }
  | { type: "disabled" };

export interface MessageParams {
  model: string;
  max_tokens: number;
  messages: ChatMessage[];
  system?: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  thinking?: ThinkingParam;
  output_config?: { effort: EffortLevel };
  // temperature / top_p / top_k はどのモデルにも送らない(モデルにより 400 になる)
}

export interface GenerationInput extends GenerationConfig {
  messages: ChatMessage[];
  maxTokens: number;
}

export function buildMessageParams(input: GenerationInput): MessageParams {
  const params: MessageParams = {
    model: input.model.id,
    max_tokens: input.maxTokens,
    messages: normalizeMessages(input.messages),
  };

  const system = buildSystem(input.knowledgeNames);
  if (system) params.system = system;

  params.thinking = buildThinking(input.model, input.thinking);

  if (input.model.efforts && input.effort) {
    params.output_config = { effort: input.effort };
  }
  return params;
}

// 選択ナレッジをシステムプロンプトへ全文注入する。
// 末尾ブロックに cache_control を付け、プロンプトキャッシュを効かせる。
function buildSystem(knowledgeNames: string[]): MessageParams["system"] {
  const selected = knowledgeNames
    .map((name) => KNOWLEDGE.find((k) => k.name === name))
    .filter((k): k is (typeof KNOWLEDGE)[number] => k !== undefined);
  if (selected.length === 0) return undefined;

  const parts = selected.map(
    (k) => `<knowledge name="${k.name}" title="${k.title}">\n${k.content}\n</knowledge>`,
  );
  const text = `以下はユーザーが選択した参考資料(ナレッジ)です。回答の際はこの内容を前提として活用してください。\n\n${parts.join("\n\n")}`;
  return [{ type: "text", text, cache_control: { type: "ephemeral" } }];
}

function buildThinking(model: ModelDef, on: boolean): ThinkingParam {
  switch (model.thinking) {
    case "fixed-adaptive-summarized":
      // Fable 5 は常時ON。{type:"disabled"} や budget_tokens は 400 になるため送らない
      return { type: "adaptive", display: "summarized" };
    case "adaptive-summarized":
      // display:"summarized" を付けないと思考テキストが空で返る(Opus 4.8 / 4.7 / Sonnet 5)
      return on ? { type: "adaptive", display: "summarized" } : { type: "disabled" };
    case "adaptive":
      return on ? { type: "adaptive" } : { type: "disabled" };
    case "budget":
      // Haiku 4.5 は adaptive 非対応
      return on
        ? { type: "enabled", budget_tokens: HAIKU_THINKING_BUDGET_TOKENS }
        : { type: "disabled" };
  }
}

// 空メッセージを除去し、同一ロールの連続をひとつに統合する(role 交互制約への保険)
function normalizeMessages(messages: ChatMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [];
  for (const m of messages) {
    if (m.content.trim() === "") continue;
    const last = result[result.length - 1];
    if (last && last.role === m.role) {
      last.content += `\n\n${m.content}`;
    } else {
      result.push({ role: m.role, content: m.content });
    }
  }
  return result;
}

// SDK 型が output_config / thinking.display 等の新パラメータを網羅していない場合に備え、
// キャストはこの 1 箇所に集約する
export function startStream(client: Anthropic, params: MessageParams) {
  return client.messages.stream(params as unknown as Anthropic.MessageStreamParams);
}

export function isUserAbortError(err: unknown): boolean {
  return err instanceof Anthropic.APIUserAbortError;
}

// ---- エラーの日本語化 --------------------------------------------------------

// SDK の型付き例外で分岐し、ユーザーに分かる日本語メッセージへ変換する
export function errorToJapanese(err: unknown): string {
  if (err instanceof ConfigError) return err.message;
  if (err instanceof Anthropic.APIUserAbortError) return "リクエストが中止されました";
  if (err instanceof Anthropic.AuthenticationError) {
    return "APIキーが無効です。ANTHROPIC_API_KEY の設定を確認してください";
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return "APIキーにこの操作を行う権限がありません";
  }
  if (err instanceof Anthropic.NotFoundError) {
    return "モデルまたはエンドポイントが見つかりません";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "レート制限に達しました。しばらく待ってから再試行してください";
  }
  if (err instanceof Anthropic.BadRequestError) {
    return `リクエストが不正です: ${apiErrorDetail(err)}`;
  }
  if (err instanceof Anthropic.InternalServerError) {
    return "Anthropic API 側でエラーが発生しています(混雑している可能性があります)。時間をおいて再試行してください";
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return "Anthropic API への接続がタイムアウトしました。時間をおいて再試行してください";
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return "Anthropic API に接続できませんでした。ネットワーク状態を確認してください";
  }
  if (err instanceof Anthropic.APIError) {
    return `APIエラー(${String(err.status ?? "不明")}): ${apiErrorDetail(err)}`;
  }
  return `予期しないエラーが発生しました: ${err instanceof Error ? err.message : String(err)}`;
}

function apiErrorDetail(err: APIError): string {
  const body = err.error as { error?: { message?: string } } | undefined;
  return body?.error?.message ?? err.message;
}
