import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QueueDatabase } from '../src/storage/database.js';
import { QueueEngine } from '../src/queue/engine.js';

let dir: string;
let db: QueueDatabase;
let engine: QueueEngine;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aq-engine-'));
  db = new QueueDatabase(join(dir, 'test.db'));
  engine = new QueueEngine(db);
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe('queue engine', () => {
  it('enqueues and dequeues FIFO', () => {
    const a = engine.enqueue({ title: 'A', priority: 1 });
    const b = engine.enqueue({ title: 'B', priority: 1 });
    const d = engine.dequeue();
    expect(d?.task.id).toBe(a.id);
    expect(d?.run.status).toBe('running');
    expect(db.getTask(a.id)?.status).toBe('running');
    expect(db.getTask(b.id)?.status).toBe('queued');
  });

  it('completes a running task', () => {
    const t = engine.enqueue({ title: 'A' });
    engine.dequeue();
    const done = engine.complete(t.id, 'ok');
    expect(done?.status).toBe('completed');
    expect(db.listRuns(t.id)[0].output).toBe('ok');
  });

  it('pauses and resumes', () => {
    const t = engine.enqueue({ title: 'A' });
    engine.dequeue();
    expect(engine.pause(t.id)?.status).toBe('paused');
    expect(engine.resume(t.id)?.status).toBe('queued');
  });

  it('cancels a queued task', () => {
    const t = engine.enqueue({ title: 'A' });
    expect(engine.cancel(t.id)?.status).toBe('cancelled');
  });

  it('recovers running tasks on startup', () => {
    const t = engine.enqueue({ title: 'A' });
    engine.dequeue();
    const r = engine.recover();
    expect(r.recovered).toBe(1);
    expect(db.getTask(t.id)?.status).toBe('failed');
    expect(db.listRuns(t.id)[0].status).toBe('failed');
  });

  it('rejects invalid transitions', () => {
    const t = engine.enqueue({ title: 'A' });
    expect(() => engine.complete(t.id)).toThrow();
    engine.cancel(t.id);
    expect(() => engine.cancel(t.id)).toThrow();
  });
});

describe('approval gates', () => {
  it('requests approval and approves with reviewer + timestamp', () => {
    const t = engine.enqueue({ title: 'A', riskLevel: 'high' });
    engine.dequeue();
    const pending = engine.requestApproval(t.id);
    expect(pending?.status).toBe('pending_approval');
    const approved = engine.approve(t.id, { reviewer: 'alice', comment: 'looks good' });
    expect(approved?.status).toBe('approved');
    const approvals = engine.listApprovals(t.id);
    expect(approvals).toHaveLength(1);
    expect(approvals[0].action).toBe('approve');
    expect(approvals[0].reviewer).toBe('alice');
    expect(approvals[0].comment).toBe('looks good');
    expect(approvals[0].createdAt).toBeTruthy();
  });

  it('rejects a pending task', () => {
    const t = engine.enqueue({ title: 'A' });
    engine.requestApproval(t.id);
    const rejected = engine.reject(t.id, { reviewer: 'bob' });
    expect(rejected?.status).toBe('rejected');
    expect(engine.listApprovals(t.id)[0].action).toBe('reject');
  });

  it('rejects invalid transitions and missing reviewer', () => {
    const t = engine.enqueue({ title: 'A' });
    expect(() => engine.approve(t.id, { reviewer: 'a' })).toThrow();
    engine.requestApproval(t.id);
    expect(() => engine.approve(t.id, { reviewer: ' ' })).toThrow();
  });
});
