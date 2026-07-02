import { Hono } from "hono";
import type { AppEnv } from "../bindings";
import {
  buildModelParams,
  buildSystemPrompt,
  createClient,
  describeApiError,
} from "../claude";
import { loadKnowledgeDocs } from "../knowledge";
import { isValidEffort, isValidModel } from "../../shared/models";
import type { ChatRequest, StreamEvent } from "../../shared/types";

const encoder = new TextEncoder();

function sse(event: StreamEvent): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
}

function parseRequest(body: unknown): ChatRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.conversationId !== "string" || !b.conversationId) return null;
  if (typeof b.model !== "string" || !isValidModel(b.model)) return null;
  if (typeof b.thinking !== "boolean") return null;
  if (typeof b.effort !== "string" || !isValidEffort(b.effort)) return null;
  const knowledge = Array.isArray(b.knowledge)
    ? b.knowledge.filter((k): k is string => typeof k === "string")
    : [];
  return {
    conversationId: b.conversationId,
    model: b.model,
    thinking: b.thinking,
    effort: b.effort,
    knowledge,
  };
}

export const chatRoute = new Hono<AppEnv>().post("/", async (c) => {
  const req = parseRequest(await c.req.json().catch(() => null));
  if (!req) return c.json({ error: "invalid request" }, 400);

  const { results } = await c.env.DB.prepare(
    "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
  )
    .bind(req.conversationId)
    .all<{ role: "user" | "assistant"; content: string }>();

  if (results.length === 0 || results[results.length - 1].role !== "user") {
    return c.json({ error: "no pending user message" }, 400);
  }

  const knowledgeDocs = await loadKnowledgeDocs(c.env.ASSETS, req.knowledge);
  const system = buildSystemPrompt(knowledgeDocs);
  const params = buildModelParams(req);
  const client = createClient(c.env.ANTHROPIC_API_KEY);
  const signal = c.req.raw.signal;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const apiStream = await client.messages.create(
          {
            ...params,
            system,
            messages: results.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            stream: true,
          },
          { signal },
        );

        let stopReason: string | null = null;
        for await (const event of apiStream) {
          if (event.type === "content_block_delta") {
            const delta = event.delta;
            if (delta.type === "text_delta") {
              controller.enqueue(sse({ type: "text", text: delta.text }));
            } else if (delta.type === "thinking_delta" && delta.thinking) {
              controller.enqueue(
                sse({ type: "thinking", text: delta.thinking }),
              );
            }
          } else if (event.type === "message_delta") {
            stopReason = event.delta.stop_reason ?? null;
          }
        }
        controller.enqueue(sse({ type: "done", stopReason }));
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          try {
            controller.enqueue(
              sse({ type: "error", message: describeApiError(error) }),
            );
          } catch {
            // クライアント切断後の書き込みは無視
          }
        }
      } finally {
        try {
          controller.close();
        } catch {
          // クライアント切断済みの場合は無視
        }
      }
    },
    cancel() {
      // クライアント側の停止(AbortController)で到達する
    },
  });

  return new Response(stream as unknown as BodyInit, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
