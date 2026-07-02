import { Hono } from "hono";
import type { AppEnv } from "../bindings";
import { newId } from "../db";
import { isValidEffort, isValidModel } from "../../shared/models";
import type { Effort } from "../../shared/models";
import type { LoopResult, LoopTask } from "../../shared/types";

interface TaskRow {
  id: string;
  title: string;
  prompt: string;
  scheduled_at: number;
  model: string;
  thinking: number;
  effort: Effort;
  status: LoopTask["status"];
  created_at: number;
  updated_at: number;
}

interface ResultRow {
  id: string;
  task_id: string;
  status: "done" | "error";
  output: string | null;
  error: string | null;
  started_at: number;
  finished_at: number;
}

function toTask(row: TaskRow): LoopTask {
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    scheduledAt: row.scheduled_at,
    model: row.model,
    thinking: row.thinking === 1,
    effort: row.effort,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toResult(row: ResultRow): LoopResult {
  return {
    id: row.id,
    taskId: row.task_id,
    status: row.status,
    output: row.output,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

interface TaskInput {
  title: string;
  prompt: string;
  scheduledAt: number;
  model: string;
  thinking: boolean;
  effort: Effort;
}

function parseTaskInput(body: unknown): TaskInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.title !== "string" || !b.title.trim() || b.title.length > 200) {
    return null;
  }
  if (
    typeof b.prompt !== "string" ||
    !b.prompt.trim() ||
    b.prompt.length > 100_000
  ) {
    return null;
  }
  if (typeof b.scheduledAt !== "number" || !Number.isFinite(b.scheduledAt)) {
    return null;
  }
  if (typeof b.model !== "string" || !isValidModel(b.model)) return null;
  if (typeof b.thinking !== "boolean") return null;
  if (typeof b.effort !== "string" || !isValidEffort(b.effort)) return null;
  return {
    title: b.title.trim(),
    prompt: b.prompt,
    scheduledAt: b.scheduledAt,
    model: b.model,
    thinking: b.thinking,
    effort: b.effort,
  };
}

export const tasksRoute = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM loop_tasks ORDER BY scheduled_at DESC LIMIT 500",
    ).all<TaskRow>();
    return c.json(results.map(toTask));
  })
  .post("/", async (c) => {
    const input = parseTaskInput(await c.req.json().catch(() => null));
    if (!input) return c.json({ error: "invalid task" }, 400);
    const now = Date.now();
    const id = newId();
    await c.env.DB.prepare(
      `INSERT INTO loop_tasks
        (id, title, prompt, scheduled_at, model, thinking, effort, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(
        id,
        input.title,
        input.prompt,
        input.scheduledAt,
        input.model,
        input.thinking ? 1 : 0,
        input.effort,
        now,
        now,
      )
      .run();
    const row = await c.env.DB.prepare("SELECT * FROM loop_tasks WHERE id = ?")
      .bind(id)
      .first<TaskRow>();
    return c.json(toTask(row!), 201);
  })
  .get("/:id", async (c) => {
    const row = await c.env.DB.prepare("SELECT * FROM loop_tasks WHERE id = ?")
      .bind(c.req.param("id"))
      .first<TaskRow>();
    if (!row) return c.json({ error: "not found" }, 404);
    return c.json(toTask(row));
  })
  .put("/:id", async (c) => {
    const id = c.req.param("id");
    const input = parseTaskInput(await c.req.json().catch(() => null));
    if (!input) return c.json({ error: "invalid task" }, 400);
    const existing = await c.env.DB.prepare(
      "SELECT status FROM loop_tasks WHERE id = ?",
    )
      .bind(id)
      .first<{ status: string }>();
    if (!existing) return c.json({ error: "not found" }, 404);
    if (existing.status === "running") {
      return c.json({ error: "実行中のタスクは編集できません" }, 409);
    }
    await c.env.DB.prepare(
      `UPDATE loop_tasks SET
        title = ?, prompt = ?, scheduled_at = ?, model = ?, thinking = ?,
        effort = ?, status = 'pending', updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        input.title,
        input.prompt,
        input.scheduledAt,
        input.model,
        input.thinking ? 1 : 0,
        input.effort,
        Date.now(),
        id,
      )
      .run();
    const row = await c.env.DB.prepare("SELECT * FROM loop_tasks WHERE id = ?")
      .bind(id)
      .first<TaskRow>();
    return c.json(toTask(row!));
  })
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    await c.env.DB.prepare("DELETE FROM loop_results WHERE task_id = ?")
      .bind(id)
      .run();
    await c.env.DB.prepare("DELETE FROM loop_tasks WHERE id = ?")
      .bind(id)
      .run();
    return c.json({ ok: true });
  })
  .get("/:id/results", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM loop_results WHERE task_id = ? ORDER BY finished_at DESC LIMIT 100",
    )
      .bind(c.req.param("id"))
      .all<ResultRow>();
    return c.json(results.map(toResult));
  });
