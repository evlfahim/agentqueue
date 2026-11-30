import { randomUUID } from 'node:crypto';
import type { QueueDatabase } from '../storage/database.js';
import type { Task, TaskStatus, NewTask, Run } from '../storage/types.js';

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

const TERMINAL: TaskStatus[] = ['completed', 'failed', 'cancelled'];

export class QueueEngine {
  constructor(private db: QueueDatabase) {}

  private event(taskId: string, type: string, message: string, data?: Record<string, unknown>): void {
    this.db.addEvent({ id: randomUUID(), taskId, type, message, data });
  }

  enqueue(input: EnqueueInput): Task {
    if (!input.title?.trim()) throw new Error('title is required');
    const id = input.id ?? randomUUID();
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
      id: randomUUID(), taskId: task.id, attempt: 1, kind: 'original',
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

  list(filter?: { status?: TaskStatus; limit?: number; offset?: number }): Task[] {
    return this.db.listTasks(filter);
  }

  get(id: string): Task | null { return this.db.getTask(id); }
}
