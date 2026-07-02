import { Hono } from "hono";
import type { AppEnv } from "../bindings";
import { newId } from "../db";
import type { ChatMessage, Conversation } from "../../shared/types";

interface ConversationRow {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  created_at: number;
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    model: row.model,
    createdAt: row.created_at,
  };
}

export const conversationsRoute = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM conversations ORDER BY updated_at DESC LIMIT 200",
    ).all<ConversationRow>();
    return c.json(results.map(toConversation));
  })
  .post("/", async (c) => {
    const body = await c.req
      .json<{ title?: string }>()
      .catch(() => ({}) as { title?: string });
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 100)
        : "新しいチャット";
    const now = Date.now();
    const id = newId();
    await c.env.DB.prepare(
      "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
    )
      .bind(id, title, now, now)
      .run();
    return c.json({ id, title, createdAt: now, updatedAt: now }, 201);
  })
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    await c.env.DB.prepare("DELETE FROM messages WHERE conversation_id = ?")
      .bind(id)
      .run();
    await c.env.DB.prepare("DELETE FROM conversations WHERE id = ?")
      .bind(id)
      .run();
    return c.json({ ok: true });
  })
  .get("/:id/messages", async (c) => {
    const id = c.req.param("id");
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
    )
      .bind(id)
      .all<MessageRow>();
    return c.json(results.map(toMessage));
  })
  .post("/:id/messages", async (c) => {
    const conversationId = c.req.param("id");
    const body = await c.req.json<{
      role?: string;
      content?: string;
      model?: string;
    }>();
    if (
      (body.role !== "user" && body.role !== "assistant") ||
      typeof body.content !== "string" ||
      body.content.length === 0 ||
      body.content.length > 400_000
    ) {
      return c.json({ error: "invalid message" }, 400);
    }
    const conv = await c.env.DB.prepare(
      "SELECT id, title FROM conversations WHERE id = ?",
    )
      .bind(conversationId)
      .first<{ id: string; title: string }>();
    if (!conv) return c.json({ error: "conversation not found" }, 404);

    const now = Date.now();
    const id = newId();
    await c.env.DB.prepare(
      "INSERT INTO messages (id, conversation_id, role, content, model, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        id,
        conversationId,
        body.role,
        body.content,
        typeof body.model === "string" ? body.model : null,
        now,
      )
      .run();

    // 最初のユーザー発言をタイトルに反映する
    const title =
      body.role === "user" && conv.title === "新しいチャット"
        ? body.content.replace(/\s+/g, " ").trim().slice(0, 40)
        : conv.title;
    await c.env.DB.prepare(
      "UPDATE conversations SET updated_at = ?, title = ? WHERE id = ?",
    )
      .bind(now, title, conversationId)
      .run();

    return c.json(
      {
        id,
        conversationId,
        role: body.role,
        content: body.content,
        model: body.model ?? null,
        createdAt: now,
      },
      201,
    );
  })
  .delete("/:id/messages/:messageId", async (c) => {
    await c.env.DB.prepare(
      "DELETE FROM messages WHERE id = ? AND conversation_id = ?",
    )
      .bind(c.req.param("messageId"), c.req.param("id"))
      .run();
    return c.json({ ok: true });
  });
