import { QueueDatabase, QueueEngine } from '@agentqueue/core';
import type { Task, TaskStatus } from '@agentqueue/core';

export interface QueueCounts {
  queued: number;
  running: number;
  pendingApproval: number;
  total: number;
}

/** Framework-free wrapper around core so it can be tested without the VS Code host. */
export class QueueService {
  private db: QueueDatabase;
  private engine: QueueEngine;

  constructor(dbPath: string) {
    this.db = new QueueDatabase(dbPath);
    this.engine = new QueueEngine(this.db);
    this.engine.recover();
  }

  close(): void { this.db.close(); }

  enqueue(title: string, opts?: { description?: string; priority?: number; riskLevel?: 'low' | 'medium' | 'high'; budgetUsd?: number | null }): Task {
    return this.engine.enqueue({ title, ...opts });
  }

  list(status?: TaskStatus, limit = 50): Task[] {
    return this.engine.list({ status, limit });
  }

  get(id: string): Task | null { return this.engine.get(id); }

  dequeue(): { task: Task; runId: string } | null {
    const r = this.engine.dequeue();
    return r ? { task: r.task, runId: r.run.id } : null;
  }

  counts(): QueueCounts {
    const all = this.engine.list({ limit: 1000 });
    return {
      queued: all.filter(t => t.status === 'queued').length,
      running: all.filter(t => t.status === 'running').length,
      pendingApproval: all.filter(t => t.status === 'pending_approval').length,
      total: all.length,
    };
  }

  pendingApprovals(): Task[] {
    return this.engine.list({ status: 'pending_approval', limit: 50 });
  }

  approve(id: string, reviewer: string, comment?: string): Task | null {
    return this.engine.approve(id, { reviewer, comment });
  }

  reject(id: string, reviewer: string, comment?: string): Task | null {
    return this.engine.reject(id, { reviewer, comment });
  }

  replay(id: string, output?: string): { task: Task; runId: string } {
    const r = this.engine.replay(id, { output });
    return { task: r.task, runId: r.run.id };
  }

  requestApproval(id: string): Task | null {
    return this.engine.requestApproval(id);
  }
}
