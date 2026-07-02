import { Hono } from "hono";
import type { AppEnv, Bindings } from "./bindings";
import { ensureSchema } from "./db";
import { chatRoute } from "./routes/chat";
import { conversationsRoute } from "./routes/conversations";
import { knowledgeRoute } from "./routes/knowledge";
import { settingsRoute } from "./routes/settings";
import { tasksRoute } from "./routes/tasks";
import { runDueTasks } from "./scheduler";

const app = new Hono<AppEnv>();

app.use("/api/*", async (c, next) => {
  await ensureSchema(c.env.DB);
  // 同一オリジンのみを想定した CSRF 対策(カスタムヘッダー必須化)
  if (c.req.method !== "GET" && c.req.header("X-Requested-With") !== "app") {
    return c.json({ error: "forbidden" }, 403);
  }
  await next();
});

app.route("/api/chat", chatRoute);
app.route("/api/conversations", conversationsRoute);
app.route("/api/tasks", tasksRoute);
app.route("/api/knowledge", knowledgeRoute);
app.route("/api/settings", settingsRoute);

app.notFound((c) => c.json({ error: "not found" }, 404));

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Bindings,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(runDueTasks(env));
  },
};
