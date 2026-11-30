export interface Migration {
  id: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'initial-schema',
    sql: `
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued','running','pending_approval','approved','rejected','completed','failed','cancelled','paused')),
        priority INTEGER NOT NULL DEFAULT 0,
        risk_level TEXT NOT NULL DEFAULT 'low'
          CHECK (risk_level IN ('low','medium','high')),
        budget_usd REAL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        error TEXT
      );
      CREATE INDEX idx_tasks_status ON tasks(status);
      CREATE INDEX idx_tasks_created ON tasks(created_at);

      CREATE TABLE approvals (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        action TEXT NOT NULL CHECK (action IN ('approve','reject','edit')),
        reviewer TEXT NOT NULL,
        comment TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_approvals_task ON approvals(task_id);

      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        attempt INTEGER NOT NULL DEFAULT 1,
        kind TEXT NOT NULL DEFAULT 'original' CHECK (kind IN ('original','replay')),
        status TEXT NOT NULL DEFAULT 'running'
          CHECK (status IN ('running','completed','failed','cancelled')),
        input_snapshot TEXT NOT NULL DEFAULT '{}',
        env_snapshot TEXT NOT NULL DEFAULT '{}',
        output TEXT,
        error TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        UNIQUE(task_id, attempt)
      );
      CREATE INDEX idx_runs_task ON runs(task_id);

      CREATE TABLE costs (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        model TEXT,
        recorded_at TEXT NOT NULL
      );
      CREATE INDEX idx_costs_task ON costs(task_id);
      CREATE INDEX idx_costs_run ON costs(run_id);

      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        message TEXT NOT NULL,
        data TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_events_task ON events(task_id);
    `,
  },
];
