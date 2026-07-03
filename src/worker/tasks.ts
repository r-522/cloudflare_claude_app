// Cron Trigger からの予約タスク実行(scheduled ハンドラ専用。Hono ルータは通らない)
import { TASK_MAX_TOKENS, getModel, type EffortLevel } from "../shared/models";
import {
  buildMessageParams,
  createClient,
  errorToJapanese,
  startStream,
} from "./claude";
import type { Env } from "./env";

const CLAIM_LIMIT_PER_TICK = 3; // 1回の Cron tick で処理する最大タスク数(残りは次の tick へ)
const STALE_RUNNING_MS = 10 * 60 * 1000; // これを超えて running のままならタイムアウト扱いで失敗にする

export interface TaskRow {
  id: string;
  prompt: string;
  model: string;
  effort: string | null;
  thinking: number;
  knowledge_names: string;
  scheduled_at: number;
  status: string;
  result: string | null;
  error: string | null;
  stop_reason: string | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

export function parseKnowledgeNames(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (Array.isArray(parsed)) return parsed.filter((n): n is string => typeof n === "string");
  } catch {
    // 破損時はナレッジなしとして扱う
  }
  return [];
}

export async function processDueTasks(env: Env): Promise<void> {
  const now = Date.now();

  // リカバリ: 長時間 running のまま残ったタスクをタイムアウト扱いで失敗にする
  await env.DB.prepare(
    "UPDATE tasks SET status = 'failed', error = ?, finished_at = ? WHERE status = 'running' AND started_at < ?",
  )
    .bind("実行が10分を超えたためタイムアウトとして失敗にしました", now, now - STALE_RUNNING_MS)
    .run();

  // 実行時刻を過ぎた待機中タスクを取得
  const due = await env.DB.prepare(
    "SELECT id FROM tasks WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at LIMIT ?",
  )
    .bind(now, CLAIM_LIMIT_PER_TICK)
    .all<{ id: string }>();

  // 条件付き UPDATE によるアトミックなクレームで二重実行を防止する
  const claimed: string[] = [];
  for (const row of due.results) {
    const res = await env.DB.prepare(
      "UPDATE tasks SET status = 'running', started_at = ? WHERE id = ? AND status = 'pending'",
    )
      .bind(Date.now(), row.id)
      .run();
    if (res.meta.changes === 1) claimed.push(row.id);
  }

  await Promise.allSettled(claimed.map((id) => runTask(env, id)));
}

async function runTask(env: Env, id: string): Promise<void> {
  const row = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first<TaskRow>();
  if (!row) return;

  try {
    const model = getModel(row.model);
    if (!model) throw new Error(`不明なモデルです: ${row.model}`);

    const params = buildMessageParams({
      model,
      effort: (row.effort ?? undefined) as EffortLevel | undefined,
      thinking: row.thinking !== 0,
      // タスクレコードに保存したナレッジ名だけを参照する(実行時に存在しないものは注入時に読み飛ばされる)
      knowledgeNames: parseKnowledgeNames(row.knowledge_names),
      messages: [{ role: "user", content: row.prompt }],
      maxTokens: TASK_MAX_TOKENS,
    });

    // タスク実行もストリーミングで呼び、finalMessage() で完了メッセージを取得する
    const client = createClient(env);
    const stream = startStream(client, params);
    const message = await stream.finalMessage();

    // stop_reason を確認してから content を読む(refusal は HTTP 200 で返る)
    if (message.stop_reason === "refusal") {
      await finishTask(env, id, {
        status: "failed",
        error: "応答が拒否されました(安全性分類による停止)",
        stopReason: message.stop_reason,
      });
      return;
    }

    const text = message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .filter((s) => s !== "")
      .join("\n");

    await finishTask(env, id, {
      status: "done",
      result: text,
      stopReason: message.stop_reason,
    });
  } catch (err) {
    await finishTask(env, id, { status: "failed", error: errorToJapanese(err) });
  }
}

async function finishTask(
  env: Env,
  id: string,
  outcome: { status: "done" | "failed"; result?: string; error?: string; stopReason?: string | null },
): Promise<void> {
  // status='running' 条件付きで更新する(タイムアウトリカバリ済みレコードの上書きを防ぐ)
  await env.DB.prepare(
    "UPDATE tasks SET status = ?, result = ?, error = ?, stop_reason = ?, finished_at = ? WHERE id = ? AND status = 'running'",
  )
    .bind(
      outcome.status,
      outcome.result ?? null,
      outcome.error ?? null,
      outcome.stopReason ?? null,
      Date.now(),
      id,
    )
    .run();
}
