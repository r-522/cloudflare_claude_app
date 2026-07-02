const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation
  ON messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS loop_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  model TEXT NOT NULL,
  thinking INTEGER NOT NULL DEFAULT 0,
  effort TEXT NOT NULL DEFAULT 'high',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','running','done','error')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loop_tasks_due
  ON loop_tasks(status, scheduled_at);
CREATE TABLE IF NOT EXISTS loop_results (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES loop_tasks(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('done','error')),
  output TEXT,
  error TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loop_results_task
  ON loop_results(task_id, finished_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

let initialized = false;

/** アイソレートごとに 1 回だけスキーマを適用する(冪等) */
export async function ensureSchema(db: D1Database): Promise<void> {
  if (initialized) return;
  const statements = SCHEMA.split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => db.prepare(s));
  await db.batch(statements);
  initialized = true;
}

export function newId(): string {
  return crypto.randomUUID();
}
