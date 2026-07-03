// タスク画面(予約作成・一覧・結果閲覧・キャンセル)
import { ApiError, apiJson, postJson } from "../api";
import { payloadFromSettings, wireGenControls } from "../controls";
import { el, must } from "../dom";
import { knowledgeItems, selectedKnowledge } from "../knowledgeState";
import { loadSettings } from "../store";
import { getModel } from "../../shared/models";
import { epochMsToJstDisplay, epochMsToJstInput } from "../../shared/time";

interface TaskItem {
  id: string;
  prompt: string;
  model: string;
  effort: string | null;
  thinking: boolean;
  knowledgeNames: string[];
  scheduledAt: number;
  status: "pending" | "running" | "done" | "failed";
  error: string | null;
  stopReason: string | null;
  createdAt: number;
  finishedAt: number | null;
  result?: string | null;
}

const STATUS_LABELS: Record<TaskItem["status"], string> = {
  pending: "待機中",
  running: "実行中",
  done: "完了",
  failed: "失敗",
};

const POLL_INTERVAL_MS = 15_000;

export interface TasksView {
  onShow(): void;
  onHide(): void;
}

export function initTasksView(): TasksView {
  const form = must<HTMLFormElement>("task-form");
  const datetimeInput = must<HTMLInputElement>("task-datetime");
  const promptInput = must<HTMLTextAreaElement>("task-prompt");
  const knowledgeBox = must<HTMLDivElement>("task-knowledge");
  const errorEl = must<HTMLParagraphElement>("task-error");
  const listEl = must<HTMLDivElement>("task-list");
  const reloadBtn = must<HTMLButtonElement>("tasks-reload");

  // モデル等の初期値はチャットと同じ保存済み設定(以降はフォーム内で独立)
  const controls = wireGenControls({
    modelSelect: must<HTMLSelectElement>("task-model"),
    effortSelect: must<HTMLSelectElement>("task-effort"),
    thinkingCheckbox: must<HTMLInputElement>("task-thinking"),
    thinkingNote: must<HTMLSpanElement>("task-thinking-note"),
    initial: loadSettings(),
  });

  let pollTimer: number | null = null;
  const resultCache = new Map<string, string>();

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void createTask();
  });
  reloadBtn.addEventListener("click", () => void loadTasks());

  function showError(message: string): void {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  // ナレッジのチェックボックス(画面を開いた時点の選択状態を初期値にする)
  function renderKnowledgeChecks(): void {
    const defaults = new Set(selectedKnowledge());
    knowledgeBox.innerHTML = "";
    const items = knowledgeItems();
    if (items.length === 0) {
      knowledgeBox.append(el("span", "control-note", "ナレッジはありません"));
      return;
    }
    for (const item of items) {
      const label = el("label", "knowledge-check");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = item.name;
      checkbox.checked = defaults.has(item.name);
      label.append(checkbox, el("span", undefined, item.title));
      knowledgeBox.append(label);
    }
  }

  function checkedNames(): string[] {
    return [...knowledgeBox.querySelectorAll<HTMLInputElement>("input:checked")].map(
      (input) => input.value,
    );
  }

  function setDefaultDatetime(): void {
    datetimeInput.min = epochMsToJstInput(Date.now());
    if (!datetimeInput.value) {
      datetimeInput.value = epochMsToJstInput(Date.now() + 10 * 60 * 1000);
    }
  }

  async function createTask(): Promise<void> {
    errorEl.hidden = true;
    const prompt = promptInput.value.trim();
    if (!prompt) {
      showError("プロンプトを入力してください");
      return;
    }
    if (!datetimeInput.value) {
      showError("実行日時を指定してください");
      return;
    }
    try {
      await postJson("/api/tasks", {
        ...payloadFromSettings(controls.getSettings()),
        knowledge: checkedNames(),
        prompt,
        scheduledAtJst: datetimeInput.value, // JST として解釈される
      });
      promptInput.value = "";
      datetimeInput.value = "";
      setDefaultDatetime();
      await loadTasks();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  async function loadTasks(): Promise<void> {
    try {
      const data = await apiJson<{ items: TaskItem[] }>("/api/tasks");
      renderList(data.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      listEl.innerHTML = "";
      listEl.append(
        el(
          "p",
          "form-error",
          `タスク一覧の取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  function renderList(items: TaskItem[]): void {
    listEl.innerHTML = "";
    if (items.length === 0) {
      listEl.append(el("p", "list-empty", "タスクはまだありません。"));
      return;
    }
    // 待機中・実行中を実行時刻の早い順に先頭へ、完了・失敗は新しい順に続ける
    const active = items
      .filter((t) => t.status === "pending" || t.status === "running")
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    const finished = items
      .filter((t) => t.status === "done" || t.status === "failed")
      .sort((a, b) => b.scheduledAt - a.scheduledAt);
    for (const task of [...active, ...finished]) listEl.append(renderTask(task));
  }

  function renderTask(task: TaskItem): HTMLElement {
    const wrap = el("article", `task-item task-${task.status}`);

    const head = el("div", "task-head");
    head.append(el("span", `stamp stamp-${task.status}`, STATUS_LABELS[task.status]));
    head.append(el("span", "task-when", `${epochMsToJstDisplay(task.scheduledAt)}(日本時間)`));

    const model = getModel(task.model);
    const opts: string[] = [model?.label ?? task.model];
    if (task.effort) opts.push(`effort: ${task.effort}`);
    opts.push(`thinking: ${task.thinking ? "ON" : "OFF"}`);
    head.append(el("span", "task-opts", opts.join(" / ")));

    const actions = el("span", "task-actions");
    if (task.status === "pending") {
      const cancelBtn = el("button", "btn btn-small", "キャンセル");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => void cancelTask(task.id));
      actions.append(cancelBtn);
    }
    if (task.status === "done") {
      const resultBtn = el("button", "btn btn-small", "結果を表示");
      resultBtn.type = "button";
      resultBtn.addEventListener("click", () => void toggleResult(task, wrap, resultBtn));
      actions.append(resultBtn);
    }
    head.append(actions);
    wrap.append(head);

    if (task.knowledgeNames.length > 0) {
      wrap.append(el("p", "task-meta-line", `ナレッジ: ${task.knowledgeNames.join("、")}`));
    }
    wrap.append(el("p", "task-prompt", task.prompt));
    if (task.status === "failed" && task.error) {
      wrap.append(el("p", "task-error-line", `失敗理由: ${task.error}`));
    }
    return wrap;
  }

  async function toggleResult(
    task: TaskItem,
    wrap: HTMLElement,
    btn: HTMLButtonElement,
  ): Promise<void> {
    const existing = wrap.querySelector(".task-result");
    if (existing) {
      existing.remove();
      btn.textContent = "結果を表示";
      return;
    }
    let text = resultCache.get(task.id);
    if (text === undefined) {
      btn.disabled = true;
      try {
        const detail = await apiJson<TaskItem>(`/api/tasks/${encodeURIComponent(task.id)}`);
        text = detail.result ?? "";
        resultCache.set(task.id, text);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) {
          showError(err instanceof Error ? err.message : String(err));
        }
        return;
      } finally {
        btn.disabled = false;
      }
    }
    const box = el("div", "task-result");
    box.append(el("div", "task-result-body", text === "" ? "(本文なし)" : text));
    if (task.stopReason === "max_tokens") {
      box.append(el("p", "msg-note", "※ 最大トークン数に達したため途中で終了しています"));
    }
    wrap.append(box);
    btn.textContent = "結果を隠す";
  }

  async function cancelTask(id: string): Promise<void> {
    if (!confirm("このタスクをキャンセル(削除)しますか?")) return;
    try {
      await apiJson(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) {
        showError(err instanceof Error ? err.message : String(err));
      }
    }
    await loadTasks();
  }

  return {
    onShow() {
      renderKnowledgeChecks();
      setDefaultDatetime();
      void loadTasks();
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => void loadTasks(), POLL_INTERVAL_MS);
      }
    },
    onHide() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    },
  };
}
