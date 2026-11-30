import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { QueueDatabase } from '../src/storage/database.js';
import { QueueEngine } from '../src/queue/engine.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('replay', () => {
  let dir: string; let db: QueueDatabase; let engine: QueueEngine;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aq-replay-'));
    db = new QueueDatabase(join(dir, 'test.db'));
    engine = new QueueEngine(db);
  });
  afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

  it('replays a task and diffs against original', () => {
    const t = engine.enqueue({ title: 'replay me' });
    engine.dequeue();
    engine.complete(t.id, 'original output');
    const res = engine.replay(t.id, { output: 'replay output' });
    expect(res.run.kind).toBe('replay');
    expect(res.run.attempt).toBe(2);
    expect(res.run.status).toBe('completed');
    const diff = engine.replayDiff(t.id);
    expect(diff.outputDiff.changed).toBe(true);
    expect(diff.outputDiff.original).toBe('original output');
    expect(diff.outputDiff.replay).toBe('replay output');
  });

  it('detects env diffs', () => {
    const t = engine.enqueue({ title: 'env test' });
    engine.dequeue();
    engine.complete(t.id, 'out');
    engine.replay(t.id, { output: 'out', envSnapshot: { node: 'v99', extra: 'x' } });
    const diff = engine.replayDiff(t.id);
    expect(diff.envDiff.node).toBeDefined();
    expect(diff.envDiff.extra).toBeDefined();
    expect(diff.inputDiff).toEqual({});
  });

  it('throws when no original run exists', () => {
    const t = engine.enqueue({ title: 'no run' });
    expect(() => engine.replay(t.id)).toThrow();
  });
});
