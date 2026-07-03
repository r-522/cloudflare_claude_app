// HTTP ルーティング(fetch エントリポイント)。すべての API をアクセスコード認証で保護する。
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { jstInputToEpochMs } from "../shared/time";
import {
  SESSION_COOKIE,
  SESSION_TTL_SEC,
  createSessionCookieValue,
  verifyAccessCode,
  verifySessionCookieValue,
} from "./auth";
import {
  buildMessageParams,
  createClient,
  errorToJapanese,
  isUserAbortError,
  parseGenerationConfig,
  startStream,
  type ChatMessage,
} from "./claude";
import type { Env } from "./env";
import { KNOWLEDGE } from "./generated/knowledge-data";
import { parseKnowledgeNames, type TaskRow } from "./tasks";

const LOGIN_FAIL_DELAY_MS = 1000; // 連続失敗対策の簡易遅延
const MAX_PROMPT_CHARS = 100_000; // タスクプロンプトの上限
const MAX_HISTORY_CHARS = 800_000; // チャット履歴全体の上限(事故防止)

export const app = new Hono<{ Bindings: Env }>();

// ---- 認証 -------------------------------------------------------------------

// /api/* をすべて保護する(ログインのみ未認証で許可)
app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/auth/login") return next();
  if (!c.env.ACCESS_CODE) {
    return c.json(
      { error: "ACCESS_CODE シークレットが設定されていません(npx wrangler secret put ACCESS_CODE)" },
      500,
    );
  }
  const ok = await verifySessionCookieValue(getCookie(c, SESSION_COOKIE), c.env.ACCESS_CODE);
  if (!ok) return c.json({ error: "認証が必要です" }, 401);
  return next();
});

app.post("/api/auth/login", async (c) => {
  if (!c.env.ACCESS_CODE) {
    return c.json(
      { error: "ACCESS_CODE シークレットが設定されていません(npx wrangler secret put ACCESS_CODE)" },
      500,
    );
  }
  const body = await c.req.json<{ code?: unknown }>().catch(() => null);
  const code = body && typeof body.code === "string" ? body.code : "";
  if (!code || !(await verifyAccessCode(code, c.env.ACCESS_CODE))) {
    await new Promise((resolve) => setTimeout(resolve, LOGIN_FAIL_DELAY_MS));
    return c.json({ error: "アクセスコードが違います" }, 401);
  }
  setCookie(c, SESSION_COOKIE, await createSessionCookieValue(c.env.ACCESS_CODE), {
    path: "/",
    httpOnly: true,
    sameSite: "Strict",
    maxAge: SESSION_TTL_SEC,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return c.json({ ok: true });
});

app.get("/api/auth/check", (c) => c.json({ ok: true }));

// ---- ナレッジ(読み取りのみ) -------------------------------------------------

app.get("/api/knowledge", (c) =>
  c.json({
    items: KNOWLEDGE.map((k) => ({ name: k.name, title: k.title, chars: k.content.length })),
  }),
);

app.get("/api/knowledge/:name", (c) => {
  const entry = KNOWLEDGE.find((k) => k.name === c.req.param("name"));
  if (!entry) return c.json({ error: "ナレッジが見つかりません" }, 404);
  return c.json({ name: entry.name, title: entry.title, content: entry.content });
});

// ---- チャット(SSE ストリーミング) --------------------------------------------

app.post("/api/chat", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: "リクエストボディが不正です" }, 400);

  const parsed = parseGenerationConfig(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json({ error: "メッセージがありません" }, 400);
  }
  const messages: ChatMessage[] = [];
  let totalChars = 0;
  for (const raw of body.messages) {
    const m = raw as { role?: unknown; content?: unknown };
    if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") {
      return c.json({ error: "メッセージの形式が不正です" }, 400);
    }
    totalChars += m.content.length;
    messages.push({ role: m.role, content: m.content });
  }
  if (totalChars > MAX_HISTORY_CHARS) {
    return c.json({ error: "会話履歴が大きすぎます。会話をクリアしてください" }, 400);
  }
  if (messages[messages.length - 1].role !== "user") {
    return c.json({ error: "最後のメッセージはユーザー発話である必要があります" }, 400);
  }

  let client;
  try {
    client = createClient(c.env);
  } catch (err) {
    return c.json({ error: errorToJapanese(err) }, 500);
  }

  const params = buildMessageParams({
    ...parsed.config,
    messages,
    maxTokens: parsed.config.model.chatMaxTokens,
  });

  return streamSSE(c, async (stream) => {
    const runner = startStream(client, params);
    stream.onAbort(() => runner.controller.abort()); // クライアント切断時は上流も中止する

    try {
      for await (const event of runner) {
        if (event.type !== "content_block_delta") continue;
        if (event.delta.type === "thinking_delta") {
          await stream.writeSSE({
            event: "thinking",
            data: JSON.stringify({ text: event.delta.thinking }),
          });
        } else if (event.delta.type === "text_delta") {
          await stream.writeSSE({
            event: "text",
            data: JSON.stringify({ text: event.delta.text }),
          });
        }
      }
      // stop_reason を確認してから応答を確定する(refusal は HTTP 200 で返る)
      const message = await runner.finalMessage();
      await stream.writeSSE({
        event: "done",
        data: JSON.stringify({ stopReason: message.stop_reason }),
      });
    } catch (err) {
      if (isUserAbortError(err)) return; // クライアント都合の中止は通知不要
      await stream
        .writeSSE({ event: "error", data: JSON.stringify({ message: errorToJapanese(err) }) })
        .catch(() => {});
    }
  });
});

// ---- タスク(予約実行) ---------------------------------------------------------

function taskToJson(row: TaskRow, includeResult: boolean) {
  return {
    id: row.id,
    prompt: row.prompt,
    model: row.model,
    effort: row.effort,
    thinking: row.thinking !== 0,
    knowledgeNames: parseKnowledgeNames(row.knowledge_names),
    scheduledAt: row.scheduled_at,
    status: row.status,
    error: row.error,
    stopReason: row.stop_reason,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    ...(includeResult ? { result: row.result } : {}),
  };
}

app.get("/api/tasks", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, prompt, model, effort, thinking, knowledge_names, scheduled_at, status, error, stop_reason, created_at, started_at, finished_at FROM tasks ORDER BY scheduled_at DESC LIMIT 200",
  ).all<TaskRow>();
  return c.json({ items: rows.results.map((row) => taskToJson(row, false)) });
});

app.get("/api/tasks/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM tasks WHERE id = ?")
    .bind(c.req.param("id"))
    .first<TaskRow>();
  if (!row) return c.json({ error: "タスクが見つかりません" }, 404);
  return c.json(taskToJson(row, true));
});

app.post("/api/tasks", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: "リクエストボディが不正です" }, 400);

  const parsed = parseGenerationConfig(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return c.json({ error: "プロンプトを入力してください" }, 400);
  if (prompt.length > MAX_PROMPT_CHARS) return c.json({ error: "プロンプトが長すぎます" }, 400);

  // 入力は JST、保存は UTC(エポックミリ秒)
  const scheduledAt = jstInputToEpochMs(
    typeof body.scheduledAtJst === "string" ? body.scheduledAtJst : "",
  );
  if (scheduledAt === null) return c.json({ error: "実行日時の形式が不正です" }, 400);
  if (scheduledAt < Date.now() - 60_000) {
    return c.json({ error: "過去の日時は指定できません(日本時間で現在以降を指定してください)" }, 400);
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO tasks (id, prompt, model, effort, thinking, knowledge_names, scheduled_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
  )
    .bind(
      id,
      prompt,
      parsed.config.model.id,
      parsed.config.effort ?? null,
      parsed.config.thinking ? 1 : 0,
      JSON.stringify(parsed.config.knowledgeNames), // 作成時点の選択をレコードに保存する
      scheduledAt,
      Date.now(),
    )
    .run();

  const row = await c.env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first<TaskRow>();
  if (!row) return c.json({ error: "タスクの作成に失敗しました" }, 500);
  return c.json(taskToJson(row, false), 201);
});

app.delete("/api/tasks/:id", async (c) => {
  const id = c.req.param("id");
  // 未実行(pending)のタスクのみ削除できる
  const res = await c.env.DB.prepare("DELETE FROM tasks WHERE id = ? AND status = 'pending'")
    .bind(id)
    .run();
  if (res.meta.changes === 1) return c.json({ ok: true });

  const row = await c.env.DB.prepare("SELECT status FROM tasks WHERE id = ?")
    .bind(id)
    .first<{ status: string }>();
  if (!row) return c.json({ error: "タスクが見つかりません" }, 404);
  return c.json({ error: "待機中のタスクのみキャンセルできます" }, 409);
});

// ---- フォールバック ------------------------------------------------------------

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "エンドポイントが見つかりません" }, 404);
  }
  return c.redirect("/"); // SPA は 1 ページ構成(タブ切替はクライアント側)
});

app.onError((err, c) => {
  console.error("unhandled error:", err);
  return c.json({ error: "サーバーエラーが発生しました" }, 500);
});
