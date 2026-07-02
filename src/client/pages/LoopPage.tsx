import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Markdown } from "../components/Markdown";
import {
  ModelControls,
  type GenerationSettings,
} from "../components/ModelControls";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "../../shared/models";
import type { LoopResult, LoopTask, TaskStatus } from "../../shared/types";

const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: "待機中",
  running: "実行中",
  done: "実行済",
  error: "エラー",
};

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** datetime-local 入力値(ローカル時刻)へ変換 */
function toLocalInputValue(ts: number): string {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

interface TaskFormValue {
  title: string;
  prompt: string;
  scheduledAtLocal: string;
  gen: GenerationSettings;
}

function emptyForm(): TaskFormValue {
  const in10min = Date.now() + 10 * 60_000;
  return {
    title: "",
    prompt: "",
    scheduledAtLocal: toLocalInputValue(in10min),
    gen: { model: DEFAULT_MODEL, thinking: true, effort: DEFAULT_EFFORT },
  };
}

function TaskFormModal({
  initial,
  title,
  onSubmit,
  onClose,
}: {
  initial: TaskFormValue;
  title: string;
  onSubmit: (value: TaskFormValue) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!value.title.trim() || !value.prompt.trim()) {
      setError("タイトルとプロンプトを入力してください。");
      return;
    }
    if (!value.scheduledAtLocal) {
      setError("実行日時を指定してください。");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(value);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2 className="modal-title">{title}</h2>
        {error && <div className="error-banner">{error}</div>}
        <div className="field">
          <span className="field-label">タイトル</span>
          <input
            className="input"
            value={value.title}
            maxLength={200}
            onChange={(e) => setValue({ ...value, title: e.target.value })}
          />
        </div>
        <div className="field">
          <span className="field-label">プロンプト</span>
          <textarea
            className="textarea"
            rows={6}
            value={value.prompt}
            onChange={(e) => setValue({ ...value, prompt: e.target.value })}
          />
        </div>
        <div className="field">
          <span className="field-label">実行日時</span>
          <input
            className="input"
            type="datetime-local"
            value={value.scheduledAtLocal}
            onChange={(e) =>
              setValue({ ...value, scheduledAtLocal: e.target.value })
            }
          />
        </div>
        <div className="field">
          <span className="field-label">生成設定</span>
          <div className="chat-toolbar" style={{ border: "none", padding: 0 }}>
            <ModelControls
              value={value.gen}
              onChange={(gen) => setValue({ ...value, gen })}
            />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TaskDetail({
  task,
  onEdit,
  onDelete,
  onClose,
}: {
  task: LoopTask;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [results, setResults] = useState<LoopResult[]>([]);

  useEffect(() => {
    void api
      .listTaskResults(task.id)
      .then(setResults)
      .catch(() => {});
  }, [task.id, task.status]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 720 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="modal-title">{task.title}</h2>
        <div className="result-meta">
          <span className={`badge badge-${task.status}`}>
            {STATUS_LABELS[task.status]}
          </span>
          <span>実行日時: {formatDateTime(task.scheduledAt)}</span>
          <span>{task.model}</span>
          <span>Thinking: {task.thinking ? "ON" : "OFF"}</span>
          <span>Effort: {task.effort}</span>
        </div>
        <div className="detail-section">
          <h3>プロンプト</h3>
          <div className="card" style={{ padding: "10px 14px" }}>
            <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>
              {task.prompt}
            </div>
          </div>
        </div>
        <div className="detail-section">
          <h3>実行結果</h3>
          <div className="card">
            {results.length === 0 && (
              <div className="empty-state">実行結果はまだありません</div>
            )}
            {results.map((result) => (
              <div key={result.id} className="result-item">
                <div className="result-meta">
                  <span className={`badge badge-${result.status}`}>
                    {result.status === "done" ? "成功" : "エラー"}
                  </span>
                  <span>{formatDateTime(result.finishedAt)}</span>
                </div>
                <div className="result-output">
                  {result.status === "done" ? (
                    <Markdown text={result.output ?? ""} />
                  ) : (
                    <span style={{ color: "var(--danger)" }}>
                      {result.error}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-danger" onClick={onDelete}>
            削除
          </button>
          {task.status !== "running" && (
            <button type="button" className="btn" onClick={onEdit}>
              編集
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LoopPage() {
  const [tasks, setTasks] = useState<LoopTask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LoopTask | null>(null);
  const [detail, setDetail] = useState<LoopTask | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await api.listTasks();
      setTasks(list);
      setDetail((prev) =>
        prev ? (list.find((t) => t.id === prev.id) ?? null) : null,
      );
    } catch {
      setError("タスクの取得に失敗しました。");
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), 30_000);
    return () => clearInterval(timer);
  }, [reload]);

  const toPayload = (value: TaskFormValue) => ({
    title: value.title.trim(),
    prompt: value.prompt,
    scheduledAt: new Date(value.scheduledAtLocal).getTime(),
    model: value.gen.model,
    thinking: value.gen.thinking,
    effort: value.gen.effort,
  });

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-header">
          <h1 className="page-title">Loop タスク</h1>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setCreating(true)}
          >
            + タスクを作成
          </button>
        </div>
        {error && <div className="error-banner">{error}</div>}
        <div className="card">
          {tasks.length === 0 ? (
            <div className="empty-state">
              タスクがありません。「タスクを作成」から未来に実行するプロンプトを登録できます。
            </div>
          ) : (
            <table className="task-table">
              <thead>
                <tr>
                  <th>タイトル</th>
                  <th>実行日時</th>
                  <th>モデル</th>
                  <th>状態</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id} onClick={() => setDetail(task)}>
                    <td>{task.title}</td>
                    <td>{formatDateTime(task.scheduledAt)}</td>
                    <td>{task.model}</td>
                    <td>
                      <span className={`badge badge-${task.status}`}>
                        {STATUS_LABELS[task.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {creating && (
        <TaskFormModal
          title="タスクを作成"
          initial={emptyForm()}
          onClose={() => setCreating(false)}
          onSubmit={async (value) => {
            await api.createTask(toPayload(value));
            await reload();
          }}
        />
      )}

      {editing && (
        <TaskFormModal
          title="タスクを編集"
          initial={{
            title: editing.title,
            prompt: editing.prompt,
            scheduledAtLocal: toLocalInputValue(editing.scheduledAt),
            gen: {
              model: editing.model,
              thinking: editing.thinking,
              effort: editing.effort,
            },
          }}
          onClose={() => setEditing(null)}
          onSubmit={async (value) => {
            await api.updateTask(editing.id, toPayload(value));
            await reload();
          }}
        />
      )}

      {detail && !editing && (
        <TaskDetail
          task={detail}
          onClose={() => setDetail(null)}
          onEdit={() => setEditing(detail)}
          onDelete={() => {
            if (!window.confirm("このタスクを削除しますか?")) return;
            void api
              .deleteTask(detail.id)
              .then(() => {
                setDetail(null);
                return reload();
              })
              .catch(() => setError("削除に失敗しました。"));
          }}
        />
      )}
    </div>
  );
}
