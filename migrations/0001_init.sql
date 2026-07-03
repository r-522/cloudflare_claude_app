-- 予約タスク(時刻は UTC のエポックミリ秒で保存する)
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  prompt TEXT NOT NULL,
  model TEXT NOT NULL,
  effort TEXT,
  thinking INTEGER NOT NULL DEFAULT 1,
  knowledge_names TEXT NOT NULL DEFAULT '[]',
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  result TEXT,
  error TEXT,
  stop_reason TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);

CREATE INDEX idx_tasks_status_scheduled ON tasks (status, scheduled_at);
