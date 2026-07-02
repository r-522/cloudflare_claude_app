import type {
  ChatMessage,
  ChatRequest,
  Conversation,
  KnowledgeEntry,
  LoopResult,
  LoopTask,
  Settings,
  StreamEvent,
} from "../shared/types";

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "app",
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError("通信に失敗しました。接続を確認してください。", 0);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `エラーが発生しました (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listConversations: () => request<Conversation[]>("/api/conversations"),
  createConversation: () =>
    request<Conversation>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  deleteConversation: (id: string) =>
    request<{ ok: boolean }>(`/api/conversations/${id}`, { method: "DELETE" }),
  listMessages: (conversationId: string) =>
    request<ChatMessage[]>(`/api/conversations/${conversationId}/messages`),
  createMessage: (
    conversationId: string,
    body: { role: "user" | "assistant"; content: string; model?: string },
  ) =>
    request<ChatMessage>(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteMessage: (conversationId: string, messageId: string) =>
    request<{ ok: boolean }>(
      `/api/conversations/${conversationId}/messages/${messageId}`,
      { method: "DELETE" },
    ),

  listTasks: () => request<LoopTask[]>("/api/tasks"),
  createTask: (
    body: Omit<LoopTask, "id" | "status" | "createdAt" | "updatedAt">,
  ) =>
    request<LoopTask>("/api/tasks", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateTask: (
    id: string,
    body: Omit<LoopTask, "id" | "status" | "createdAt" | "updatedAt">,
  ) =>
    request<LoopTask>(`/api/tasks/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteTask: (id: string) =>
    request<{ ok: boolean }>(`/api/tasks/${id}`, { method: "DELETE" }),
  listTaskResults: (id: string) =>
    request<LoopResult[]>(`/api/tasks/${id}/results`),

  listKnowledge: () => request<KnowledgeEntry[]>("/api/knowledge"),
  readKnowledge: (name: string) =>
    request<{ name: string; content: string }>(
      `/api/knowledge/${encodeURIComponent(name)}`,
    ),

  getSettings: () => request<Settings>("/api/settings"),
  saveSettings: (settings: Settings) =>
    request<{ ok: boolean }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
};

export interface StreamHandlers {
  onThinking: (text: string) => void;
  onText: (text: string) => void;
  onDone: (stopReason: string | null) => void;
  onError: (message: string) => void;
}

/** チャット応答を SSE でストリーミング受信する */
export async function streamChat(
  body: ChatRequest,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "app",
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    handlers.onError("通信に失敗しました。接続を確認してください。");
    return;
  }

  if (!res.ok || !res.body) {
    handlers.onError(`リクエストに失敗しました (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        let event: StreamEvent;
        try {
          event = JSON.parse(line.slice(6)) as StreamEvent;
        } catch {
          continue;
        }
        switch (event.type) {
          case "thinking":
            handlers.onThinking(event.text);
            break;
          case "text":
            handlers.onText(event.text);
            break;
          case "done":
            handlers.onDone(event.stopReason);
            break;
          case "error":
            handlers.onError(event.message);
            break;
        }
      }
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      handlers.onError("ストリーミングが中断されました。");
    }
  }
}
