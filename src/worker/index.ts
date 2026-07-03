// Worker エントリポイント。
// fetch(Hono ルータ)と scheduled(Cron Trigger)は別エントリポイントである点に注意。
import { app } from "./app";
import type { Env } from "./env";
import { processDueTasks } from "./tasks";

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => app.fetch(request, env, ctx),

  // Cron は UTC で毎分発火する(タスクの時刻比較もすべて UTC で行う)
  scheduled: async (_controller: ScheduledController, env: Env, _ctx: ExecutionContext) => {
    await processDueTasks(env);
  },
};
