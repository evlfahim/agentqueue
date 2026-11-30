import { randomId } from '../util/id.js';
import type { QueueDatabase } from '../storage/database.js';
import type { Task, TaskStatus, NewTask, Run, Cost } from '../storage/types.js';

export interface EnqueueInput {
  title: string;
  description?: string;
  priority?: number;
  riskLevel?: 'low' | 'medium' | 'high';
  budgetUsd?: number | null;
  id?: string;
}

export interface DequeueResult {
  task: Task;
  run: Run;
}

export interface ApprovalInput {
  reviewer: string;
  comment?: string | null;
}

export interface CostInput {
  runId?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model?: string | null;
}

const TERMINAL: TaskStatus[] = ['completed', 'failed', 'cancelled'];

export class QueueEngine {
  constructor(private db: QueueDatabase) {}

  private event(taskId: string, type: string, message: string, data?: Record<string, unknown>): void {
    this.db.addEvent({ id: randomId(), taskId, type, message, data });
  }

  enqueue(input: EnqueueInput): Task {
    if (!input.title?.trim()) throw new Error('title is required');
    const id = input.id ?? randomId();
    const task = this.db.insertTask({
      id,
      title: input.title.trim(),
      description: input.description,
      priority: input.priority,
      riskLevel: input.riskLevel,
      budgetUsd: input.budgetUsd ?? null,
    } as NewTask);
    this.event(id, 'enqueued', `Task enqueued: ${task.title}`);
    return task;
  }

  dequeue(): DequeueResult | null {
    const queued = this.db.listTasks({ status: 'queued', limit: 1 });
    const task = queued[0];
    if (!task) return null;
    const now = new Date().toISOString();
    const updated = this.db.updateTaskStatus(task.id, 'running', { startedAt: now });
    const run = this.db.insertRun({
      id: randomId(), taskId: task.id, attempt: 1, kind: 'original',
      status: 'running', inputSnapshot: { title: task.title, description: task.description },
      envSnapshot: { node: process.version }, startedAt: now,
    });
    this.event(task.id, 'started', 'Task dequeued and started', { runId: run.id });
    return { task: updated!, run };
  }

  complete(taskId: string, output?: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'running') throw new Error(`cannot complete task in status ${task.status}`);
    const now = new Date().toISOString();
    const runs = this.db.listRuns(taskId);
    const run = runs.find(r => r.status === 'running');
    if (run) this.db.updateRun(run.id, { status: 'completed', output: output ?? null, finishedAt: now });
    const updated = this.db.updateTaskStatus(taskId, 'completed', { finishedAt: now });
    this.event(taskId, 'completed', 'Task completed');
    return updated;
  }

  fail(taskId: string, error: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'running' && task.status !== 'paused') throw new Error(`cannot fail task in status ${task.status}`);
    const now = new Date().toISOString();
    const runs = this.db.listRuns(taskId);
    const run = runs.find(r => r.status === 'running');
    if (run) this.db.updateRun(run.id, { status: 'failed', error, finishedAt: now });
    const updated = this.db.updateTaskStatus(taskId, 'failed', { finishedAt: now, error });
    this.event(taskId, 'failed', `Task failed: ${error}`);
    return updated;
  }

  pause(taskId: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
      throw new Error(`cannot pause terminal task in status ${task.status}`);
    }
    const updated = this.db.updateTaskStatus(taskId, 'paused');
    this.event(taskId, 'paused', 'Task paused');
    return updated;
  }

  resume(taskId: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'paused') throw new Error(`cannot resume task in status ${task.status}`);
    const updated = this.db.updateTaskStatus(taskId, 'queued');
    this.event(taskId, 'resumed', 'Task resumed');
    return updated;
  }

  cancel(taskId: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (TERMINAL.includes(task.status)) throw new Error(`cannot cancel terminal task in status ${task.status}`);
    const now = new Date().toISOString();
    const runs = this.db.listRuns(taskId);
    const run = runs.find(r => r.status === 'running');
    if (run) this.db.updateRun(run.id, { status: 'cancelled', finishedAt: now });
    const updated = this.db.updateTaskStatus(taskId, 'cancelled', { finishedAt: now });
    this.event(taskId, 'cancelled', 'Task cancelled');
    return updated;
  }

  /** Crash-safe recovery: tasks stuck in 'running' at startup are marked failed. */
  recover(): { recovered: number; taskIds: string[] } {
    const running = this.db.listTasks({ status: 'running', limit: 1000 });
    const now = new Date().toISOString();
    const ids: string[] = [];
    for (const task of running) {
      const runs = this.db.listRuns(task.id);
      const run = runs.find(r => r.status === 'running');
      if (run) this.db.updateRun(run.id, { status: 'failed', error: 'interrupted by restart', finishedAt: now });
      this.db.updateTaskStatus(task.id, 'failed', { finishedAt: now, error: 'interrupted by restart' });
      this.event(task.id, 'recovered', 'Task recovered from interrupted running state');
      ids.push(task.id);
    }
    return { recovered: ids.length, taskIds: ids };
  }

  requestApproval(taskId: string): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'running' && task.status !== 'queued') throw new Error(`cannot request approval for task in status ${task.status}`);
    const updated = this.db.updateTaskStatus(taskId, 'pending_approval');
    this.event(taskId, 'approval_requested', 'Approval requested');
    return updated;
  }

  approve(taskId: string, input: ApprovalInput): Task | null {
    return this.decide(taskId, 'approve', input);
  }

  reject(taskId: string, input: ApprovalInput): Task | null {
    return this.decide(taskId, 'reject', input);
  }

  private decide(taskId: string, action: 'approve' | 'reject', input: ApprovalInput): Task | null {
    const task = this.db.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'pending_approval') throw new Error(`cannot ${action} task in status ${task.status}`);
    if (!input.reviewer?.trim()) throw new Error('reviewer is required');
    const approval = this.db.addApproval({ id: randomId(), taskId, action, reviewer: input.reviewer.trim(), comment: input.comment ?? null });
    const updated = this.db.updateTaskStatus(taskId, action === 'approve' ? 'approved' : 'rejected');
    this.event(taskId, action === 'approve' ? 'approved' : 'rejected', `Task ${action}d by ${approval.reviewer}`, { approvalId: approval.id });
    return updated;
  }

  recordCost(taskId: string, input: CostInput): Cost {
    const task = this.db.getTask(taskId);
    if (!task) throw new Error(`task ${taskId} not found`);
    if (input.inputTokens < 0 || input.outputTokens < 0) throw new Error('token counts must be >= 0');
    if (input.costUsd < 0) throw new Error('costUsd must be >= 0');
    let runId = input.runId;
    if (!runId) {
      const runs = this.db.listRuns(taskId);
      const run = runs.find(r => r.status === 'running') ?? runs[runs.length - 1];
      if (!run) throw new Error('no run found for task');
      runId = run.id;
    } else {
      const run = this.db.getRun(runId);
      if (!run || run.taskId !== taskId) throw new Error('run does not belong to task');
    }
    const cost = this.db.addCost({
      id: randomId(), runId, taskId,
      inputTokens: input.inputTokens, outputTokens: input.outputTokens,
      costUsd: input.costUsd, model: input.model ?? null,
    });
    const total = this.db.totalCostUsd(taskId);
    if (task.budgetUsd != null && total > task.budgetUsd) {
      this.event(taskId, 'budget_exceeded', `Budget exceeded: $${total.toFixed(4)} > $${task.budgetUsd.toFixed(4)}`, { totalUsd: total, budgetUsd: task.budgetUsd });
    }
    return cost;
  }

  costSummary(taskId: string): { totalUsd: number; totalTokens: number; runs: number; budgetUsd: number | null; remainingUsd: number | null; exceeded: boolean } {
    const task = this.db.getTask(taskId);
    if (!task) throw new Error(`task ${taskId} not found`);
    const costs = this.db.listCosts(taskId);
    const totalUsd = costs.reduce((s, c) => s + c.costUsd, 0);
    const totalTokens = costs.reduce((s, c) => s + c.totalTokens, 0);
    const budget = task.budgetUsd;
    return {
      totalUsd, totalTokens, runs: costs.length, budgetUsd: budget,
      remainingUsd: budget != null ? Math.max(0, budget - totalUsd) : null,
      exceeded: budget != null && totalUsd > budget,
    };
  }

  listApprovals(taskId: string) {
    return this.db.listApprovals(taskId);
  }

  list(filter?: { status?: TaskStatus; limit?: number; offset?: number }): Task[] {
    return this.db.listTasks(filter);
  }

  get(id: string): Task | null { return this.db.getTask(id); }

  replay(taskId: string, opts?: { output?: string; envSnapshot?: Record<string, unknown> }): ReplayResult {
    const task = this.db.getTask(taskId);
    if (!task) throw new Error(`task ${taskId} not found`);
    const runs = this.db.listRuns(taskId);
    const original = runs.find(r => r.kind === 'original');
    if (!original) throw new Error('no original run found for task');
    const attempt = runs.length + 1;
    const now = new Date().toISOString();
    const run = this.db.insertRun({
      id: randomId(), taskId, attempt, kind: 'replay', status: 'running',
      inputSnapshot: { ...original.inputSnapshot },
      envSnapshot: opts?.envSnapshot ?? { ...original.envSnapshot },
      startedAt: now,
    });
    this.event(taskId, 'replay_started', `Replay attempt ${attempt} started`, { runId: run.id, originalRunId: original.id });
    // complete the replay run immediately (caller supplies output)
    const updated = this.db.updateRun(run.id, { status: 'completed', output: opts?.output ?? null, finishedAt: now });
    this.event(taskId, 'replay_completed', `Replay attempt ${attempt} completed`, { runId: run.id });
    return { task, run: updated!, originalRun: original };
  }

  replayDiff(taskId: string, replayRunId?: string): ReplayDiff {
    const runs = this.db.listRuns(taskId);
    const original = runs.find(r => r.kind === 'original');
    if (!original) throw new Error('no original run found for task');
    const replay = replayRunId ? runs.find(r => r.id === replayRunId) : runs.filter(r => r.kind === 'replay').pop();
    if (!replay) throw new Error('no replay run found for task');
    return {
      originalRunId: original.id,
      replayRunId: replay.id,
      inputDiff: diffSnapshots(original.inputSnapshot, replay.inputSnapshot),
      envDiff: diffSnapshots(original.envSnapshot, replay.envSnapshot),
      outputDiff: { original: original.output, replay: replay.output, changed: original.output !== replay.output },
      errorDiff: { original: original.error, replay: replay.error, changed: original.error !== replay.error },
      statusDiff: { original: original.status, replay: replay.status, changed: original.status !== replay.status },
    };
  }
}

export interface ReplayResult {
  task: Task;
  run: Run;
  originalRun: Run;
}

export interface ReplayDiff {
  originalRunId: string;
  replayRunId: string;
  inputDiff: Record<string, { original: unknown; replay: unknown }>;
  envDiff: Record<string, { original: unknown; replay: unknown }>;
  outputDiff: { original: string | null; replay: string | null; changed: boolean };
  errorDiff: { original: string | null; replay: string | null; changed: boolean };
  statusDiff: { original: string; replay: string; changed: boolean };
}

function diffSnapshots(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, { original: unknown; replay: unknown }> {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: Record<string, { original: unknown; replay: unknown }> = {};
  for (const k of keys) {
    const av = a[k]; const bv = b[k];
    if (JSON.stringify(av) !== JSON.stringify(bv)) out[k] = { original: av ?? null, replay: bv ?? null };
  }
  return out;
}
