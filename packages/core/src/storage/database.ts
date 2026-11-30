import Database from 'better-sqlite3';
import { migrate, currentMigration } from './migrate.js';
import type {
  Task, NewTask, Approval, ApprovalAction, Run, RunKind, RunStatus, Cost, QueueEvent, RiskLevel, TaskStatus,
} from './types.js';

interface TaskRow {
  id: string; title: string; description: string; status: string; priority: number;
  risk_level: string; budget_usd: number | null; created_at: string; updated_at: string;
  started_at: string | null; finished_at: string | null; error: string | null;
}
interface ApprovalRow { id: string; task_id: string; action: string; reviewer: string; comment: string | null; created_at: string; }
interface RunRow {
  id: string; task_id: string; attempt: number; kind: string; status: string;
  input_snapshot: string; env_snapshot: string; output: string | null; error: string | null;
  started_at: string; finished_at: string | null;
}
interface CostRow {
  id: string; run_id: string; task_id: string; input_tokens: number; output_tokens: number;
  total_tokens: number; cost_usd: number; model: string | null; recorded_at: string;
}
interface EventRow { id: string; task_id: string; type: string; message: string; data: string | null; created_at: string; }

function rowToTask(r: TaskRow): Task {
  return {
    id: r.id, title: r.title, description: r.description, status: r.status as TaskStatus,
    priority: r.priority, riskLevel: r.risk_level as RiskLevel, budgetUsd: r.budget_usd,
    createdAt: r.created_at, updatedAt: r.updated_at, startedAt: r.started_at,
    finishedAt: r.finished_at, error: r.error,
  };
}
function rowToApproval(r: ApprovalRow): Approval {
  return { id: r.id, taskId: r.task_id, action: r.action as ApprovalAction, reviewer: r.reviewer, comment: r.comment, createdAt: r.created_at };
}
function rowToRun(r: RunRow): Run {
  return {
    id: r.id, taskId: r.task_id, attempt: r.attempt, kind: r.kind as RunKind, status: r.status as RunStatus,
    inputSnapshot: JSON.parse(r.input_snapshot), envSnapshot: JSON.parse(r.env_snapshot),
    output: r.output, error: r.error, startedAt: r.started_at, finishedAt: r.finished_at,
  };
}
function rowToCost(r: CostRow): Cost {
  return {
    id: r.id, runId: r.run_id, taskId: r.task_id, inputTokens: r.input_tokens,
    outputTokens: r.output_tokens, totalTokens: r.total_tokens, costUsd: r.cost_usd,
    model: r.model, recordedAt: r.recorded_at,
  };
}
function rowToEvent(r: EventRow): QueueEvent {
  return { id: r.id, taskId: r.task_id, type: r.type, message: r.message, data: r.data ? JSON.parse(r.data) : null, createdAt: r.created_at };
}

export class QueueDatabase {
  private db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    migrate(this.db);
  }

  close(): void { this.db.close(); }

  migrationVersion(): number { return currentMigration(this.db); }

  // ---- tasks ----
  insertTask(t: NewTask): Task {
    const now = new Date().toISOString();
    const created = t.createdAt ?? now;
    this.db.prepare(`
      INSERT INTO tasks (id, title, description, status, priority, risk_level, budget_usd, created_at, updated_at)
      VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?)
    `).run(t.id, t.title, t.description ?? '', t.priority ?? 0, t.riskLevel ?? 'low', t.budgetUsd ?? null, created, now);
    return this.getTask(t.id)!;
  }

  getTask(id: string): Task | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    return row ? rowToTask(row) : null;
  }

  listTasks(filter?: { status?: TaskStatus; limit?: number; offset?: number }): Task[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter?.status) { clauses.push('status = ?'); params.push(filter.status); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = filter?.limit ?? 100;
    const offset = filter?.offset ?? 0;
    const rows = this.db.prepare(
      `SELECT * FROM tasks ${where} ORDER BY priority DESC, created_at ASC LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset) as TaskRow[];
    return rows.map(rowToTask);
  }

  updateTaskStatus(id: string, status: TaskStatus, extra?: { startedAt?: string | null; finishedAt?: string | null; error?: string | null }): Task | null {
    const task = this.getTask(id);
    if (!task) return null;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE tasks SET status = ?, updated_at = ?,
        started_at = COALESCE(?, started_at),
        finished_at = COALESCE(?, finished_at),
        error = COALESCE(?, error)
      WHERE id = ?
    `).run(status, now, extra?.startedAt ?? null, extra?.finishedAt ?? null, extra?.error ?? null, id);
    return this.getTask(id);
  }

  // ---- approvals ----
  addApproval(a: { id: string; taskId: string; action: ApprovalAction; reviewer: string; comment?: string | null; createdAt?: string }): Approval {
    const created = a.createdAt ?? new Date().toISOString();
    this.db.prepare(`
      INSERT INTO approvals (id, task_id, action, reviewer, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)
    `).run(a.id, a.taskId, a.action, a.reviewer, a.comment ?? null, created);
    return this.getApproval(a.id)!;
  }

  getApproval(id: string): Approval | null {
    const row = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : null;
  }

  listApprovals(taskId: string): Approval[] {
    const rows = this.db.prepare('SELECT * FROM approvals WHERE task_id = ? ORDER BY created_at ASC').all(taskId) as ApprovalRow[];
    return rows.map(rowToApproval);
  }

  // ---- runs ----
  insertRun(r: {
    id: string; taskId: string; attempt: number; kind: RunKind; status?: RunStatus;
    inputSnapshot?: Record<string, unknown>; envSnapshot?: Record<string, unknown>;
    output?: string | null; error?: string | null; startedAt?: string; finishedAt?: string | null;
  }): Run {
    const started = r.startedAt ?? new Date().toISOString();
    this.db.prepare(`
      INSERT INTO runs (id, task_id, attempt, kind, status, input_snapshot, env_snapshot, output, error, started_at, finished_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(r.id, r.taskId, r.attempt, r.kind, r.status ?? 'running',
      JSON.stringify(r.inputSnapshot ?? {}), JSON.stringify(r.envSnapshot ?? {}),
      r.output ?? null, r.error ?? null, started, r.finishedAt ?? null);
    return this.getRun(r.id)!;
  }

  getRun(id: string): Run | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined;
    return row ? rowToRun(row) : null;
  }

  listRuns(taskId: string): Run[] {
    const rows = this.db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY attempt ASC').all(taskId) as RunRow[];
    return rows.map(rowToRun);
  }

  updateRun(id: string, patch: { status?: RunStatus; output?: string | null; error?: string | null; finishedAt?: string | null }): Run | null {
    const run = this.getRun(id);
    if (!run) return null;
    this.db.prepare(`
      UPDATE runs SET status = ?, output = ?, error = ?, finished_at = ? WHERE id = ?
    `).run(patch.status ?? run.status, patch.output !== undefined ? patch.output : run.output,
      patch.error !== undefined ? patch.error : run.error,
      patch.finishedAt !== undefined ? patch.finishedAt : run.finishedAt, id);
    return this.getRun(id);
  }

  // ---- costs ----
  addCost(c: {
    id: string; runId: string; taskId: string; inputTokens: number; outputTokens: number;
    costUsd: number; model?: string | null; recordedAt?: string;
  }): Cost {
    const total = c.inputTokens + c.outputTokens;
    const recorded = c.recordedAt ?? new Date().toISOString();
    this.db.prepare(`
      INSERT INTO costs (id, run_id, task_id, input_tokens, output_tokens, total_tokens, cost_usd, model, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(c.id, c.runId, c.taskId, c.inputTokens, c.outputTokens, total, c.costUsd, c.model ?? null, recorded);
    return this.getCost(c.id)!;
  }

  getCost(id: string): Cost | null {
    const row = this.db.prepare('SELECT * FROM costs WHERE id = ?').get(id) as CostRow | undefined;
    return row ? rowToCost(row) : null;
  }

  listCosts(taskId: string): Cost[] {
    const rows = this.db.prepare('SELECT * FROM costs WHERE task_id = ? ORDER BY recorded_at ASC').all(taskId) as CostRow[];
    return rows.map(rowToCost);
  }

  totalCostUsd(taskId: string): number {
    const row = this.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM costs WHERE task_id = ?').get(taskId) as { total: number };
    return row.total;
  }

  // ---- events ----
  addEvent(e: { id: string; taskId: string; type: string; message: string; data?: Record<string, unknown> | null; createdAt?: string }): QueueEvent {
    const created = e.createdAt ?? new Date().toISOString();
    this.db.prepare(`
      INSERT INTO events (id, task_id, type, message, data, created_at) VALUES (?, ?, ?, ?, ?, ?)
    `).run(e.id, e.taskId, e.type, e.message, e.data ? JSON.stringify(e.data) : null, created);
    return this.getEvent(e.id)!;
  }

  getEvent(id: string): QueueEvent | null {
    const row = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined;
    return row ? rowToEvent(row) : null;
  }

  listEvents(taskId: string): QueueEvent[] {
    const rows = this.db.prepare('SELECT * FROM events WHERE task_id = ? ORDER BY created_at ASC').all(taskId) as EventRow[];
    return rows.map(rowToEvent);
  }
}
