import { Hono } from "hono";
import type { AppEnv } from "../bindings";

const ALLOWED_KEYS = new Set([
  "defaultModel",
  "defaultThinking",
  "defaultEffort",
  "knowledgeSelection",
]);

export const settingsRoute = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT key, value FROM settings",
    ).all<{ key: string; value: string }>();
    const settings: Record<string, string> = {};
    for (const row of results) settings[row.key] = row.value;
    return c.json(settings);
  })
  .put("/", async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const entries = Object.entries(body).filter(
      ([key, value]) =>
        ALLOWED_KEYS.has(key) &&
        typeof value === "string" &&
        value.length <= 10_000,
    ) as [string, string][];
    if (entries.length > 0) {
      await c.env.DB.batch(
        entries.map(([key, value]) =>
          c.env.DB.prepare(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          ).bind(key, value),
        ),
      );
    }
    return c.json({ ok: true });
  });
