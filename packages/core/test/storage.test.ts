import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QueueDatabase } from '../src/storage/database.js';

let dir: string;
let db: QueueDatabase;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentqueue-test-'));
  db = new QueueDatabase(join(dir, 'test.db'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('applies initial migration and is idempotent', () => {
    expect(db.migrationVersion()).toBe(1);
    const db2 = new QueueDatabase(join(dir, 'test.db'));
    expect(db2.migrationVersion()).toBe(1);
    db2.close();
  });
});

describe('tasks', () => {
  it('inserts and retrieves a task', () => {
    const t = db.insertTask({ id: 't1', title: 'Test task', description: 'desc', priority: 5, riskLevel: 'high', budgetUsd: 1.5 });
    expect(t.status).toBe('queued');
    expect(t.priority).toBe(5);
    expect(t.riskLevel).toBe('high');
    expect(t.budgetUsd).toBe(1.5);
    expect(db.getTask('t1')?.title).toBe('Test task');
  });

  it('lists tasks ordered by priority desc', () => {
    db.insertTask({ id: 'a', title: 'low', priority: 1 });
    db.insertTask({ id: 'b', title: 'high', priority: 9 });
    db.insertTask({ id: 'c', title: 'mid', priority: 5 });
    const list = db.listTasks();
    expect(list.map(t => t.id)).toEqual(['b', 'c', 'a']);
  });

  it('updates status', () => {
    db.insertTask({ id: 't1', title: 'x' });
    const updated = db.updateTaskStatus('t1', 'running', { startedAt: '2026-01-01T00:00:00Z' });
    expect(updated?.status).toBe('running');
    expect(updated?.startedAt).toBe('2026-01-01T00:00:00Z');
  });
});

describe('approvals', () => {
  it('records approvals', () => {
    db.insertTask({ id: 't1', title: 'x' });
    const a = db.addApproval({ id: 'a1', taskId: 't1', action: 'approve', reviewer: 'alice', comment: 'ok' });
    expect(a.reviewer).toBe('alice');
    expect(db.listApprovals('t1')).toHaveLength(1);
  });
});

describe('runs and costs', () => {
  it('records run, cost and totals', () => {
    db.insertTask({ id: 't1', title: 'x' });
    const r = db.insertRun({ id: 'r1', taskId: 't1', attempt: 1, kind: 'original', inputSnapshot: { cmd: 'ls' } });
    expect(r.status).toBe('running');
    expect(r.inputSnapshot).toEqual({ cmd: 'ls' });
    const c = db.addCost({ id: 'c1', runId: 'r1', taskId: 't1', inputTokens: 100, outputTokens: 50, costUsd: 0.02 });
    expect(c.totalTokens).toBe(150);
    expect(db.totalCostUsd('t1')).toBeCloseTo(0.02);
    db.updateRun('r1', { status: 'completed', output: 'done', finishedAt: '2026-01-01T00:01:00Z' });
    expect(db.getRun('r1')?.status).toBe('completed');
  });
});

describe('events', () => {
  it('records events', () => {
    db.insertTask({ id: 't1', title: 'x' });
    db.addEvent({ id: 'e1', taskId: 't1', type: 'queued', message: 'Task queued', data: { foo: 1 } });
    const events = db.listEvents('t1');
    expect(events).toHaveLength(1);
    expect(events[0].data).toEqual({ foo: 1 });
  });
});
