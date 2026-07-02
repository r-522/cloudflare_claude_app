import type { Effort } from "./models";

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  createdAt: number;
}

export type TaskStatus = "pending" | "running" | "done" | "error";

export interface LoopTask {
  id: string;
  title: string;
  prompt: string;
  scheduledAt: number;
  model: string;
  thinking: boolean;
  effort: Effort;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
}

export interface LoopResult {
  id: string;
  taskId: string;
  status: "done" | "error";
  output: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number;
}

export interface KnowledgeEntry {
  name: string;
  title: string;
  size: number;
}

export interface ChatRequest {
  conversationId: string;
  model: string;
  thinking: boolean;
  effort: Effort;
  knowledge: string[];
}

/** サーバー → クライアントの SSE イベント */
export type StreamEvent =
  | { type: "thinking"; text: string }
  | { type: "text"; text: string }
  | { type: "done"; stopReason: string | null }
  | { type: "error"; message: string };

export type Settings = Record<string, string>;
