import type { Bindings } from "./bindings";
import { ensureSchema, newId } from "./db";
import { buildModelParams, createClient, describeApiError } from "./claude";
import type { Effort } from "../shared/models";

interface DueTaskRow {
  id: string;
  prompt: string;
  model: string;
  thinking: number;
  effort: Effort;
}

/** 実行時刻を過ぎた待機中タスクを実行し、結果を保存する */
export async function runDueTasks(env: Bindings): Promise<void> {
  await ensureSchema(env.DB);
  const now = Date.now();
  const { results } = await env.DB.prepare(
    "SELECT id, prompt, model, thinking, effort FROM loop_tasks WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 5",
  )
    .bind(now)
    .all<DueTaskRow>();

  for (const task of results) {
    // 多重実行を防ぐため、pending のままの場合のみ running へ遷移させる
    const claimed = await env.DB.prepare(
      "UPDATE loop_tasks SET status = 'running', updated_at = ? WHERE id = ? AND status = 'pending'",
    )
      .bind(Date.now(), task.id)
      .run();
    if (claimed.meta.changes === 0) continue;
    await executeTask(env, task);
  }
}

async function executeTask(env: Bindings, task: DueTaskRow): Promise<void> {
  const startedAt = Date.now();
  let status: "done" | "error" = "done";
  let output: string | null = null;
  let errorMessage: string | null = null;

  try {
    const client = createClient(env.ANTHROPIC_API_KEY);
    const params = buildModelParams({
      model: task.model,
      thinking: task.thinking === 1,
      effort: task.effort,
    });
    const stream = client.messages.stream({
      ...params,
      messages: [{ role: "user", content: task.prompt }],
    });
    const message = await stream.finalMessage();
    output = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n");
  } catch (error) {
    status = "error";
    errorMessage = describeApiError(error);
    console.error(`loop task ${task.id} failed:`, error);
  }

  const finishedAt = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO loop_results (id, task_id, status, output, error, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      newId(),
      task.id,
      status,
      output,
      errorMessage,
      startedAt,
      finishedAt,
    ),
    env.DB.prepare(
      "UPDATE loop_tasks SET status = ?, updated_at = ? WHERE id = ?",
    ).bind(status, finishedAt, task.id),
  ]);
}
