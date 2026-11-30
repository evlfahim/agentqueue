import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QueueDatabase } from '../src/storage/database.js';
import { QueueEngine } from '../src/queue/engine.js';

let dir: string; let db: QueueDatabase; let engine: QueueEngine;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aq-cost-'));
  db = new QueueDatabase(join(dir, 'test.db'));
  engine = new QueueEngine(db);
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe('cost tracking', () => {
  it('records cost per run and summarizes', () => {
    const t = engine.enqueue({ title: 'task', budgetUsd: 1 });
    const { run } = engine.dequeue()!;
    engine.recordCost(t.id, { runId: run.id, inputTokens: 100, outputTokens: 50, costUsd: 0.02, model: 'gpt-x' });
    engine.recordCost(t.id, { runId: run.id, inputTokens: 10, outputTokens: 5, costUsd: 0.01 });
    const s = engine.costSummary(t.id);
    expect(s.totalUsd).toBeCloseTo(0.03);
    expect(s.totalTokens).toBe(165);
    expect(s.runs).toBe(2);
    expect(s.exceeded).toBe(false);
    expect(s.remainingUsd).toBeCloseTo(0.97);
  });

  it('emits budget_exceeded event when budget exceeded', () => {
    const t = engine.enqueue({ title: 'task', budgetUsd: 0.01 });
    const { run } = engine.dequeue()!;
    engine.recordCost(t.id, { runId: run.id, inputTokens: 1, outputTokens: 1, costUsd: 0.02 });
    const events = db.listEvents(t.id).filter(e => e.type === 'budget_exceeded');
    expect(events.length).toBe(1);
    expect(engine.costSummary(t.id).exceeded).toBe(true);
  });

  it('rejects invalid cost input', () => {
    const t = engine.enqueue({ title: 'task' });
    engine.dequeue();
    expect(() => engine.recordCost(t.id, { inputTokens: -1, outputTokens: 0, costUsd: 0 })).toThrow();
    expect(() => engine.recordCost(t.id, { inputTokens: 0, outputTokens: 0, costUsd: -0.1 })).toThrow();
  });
});
