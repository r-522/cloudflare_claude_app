import { Hono } from "hono";
import type { AppEnv } from "../bindings";
import { listKnowledge, readKnowledge } from "../knowledge";

export const knowledgeRoute = new Hono<AppEnv>()
  .get("/", async (c) => {
    return c.json(await listKnowledge(c.env.ASSETS));
  })
  .get("/:name", async (c) => {
    const content = await readKnowledge(c.env.ASSETS, c.req.param("name"));
    if (content === null) return c.json({ error: "not found" }, 404);
    return c.json({ name: c.req.param("name"), content });
  });
