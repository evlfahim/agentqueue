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
