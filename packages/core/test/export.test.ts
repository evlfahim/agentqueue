import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QueueDatabase, QueueEngine, buildHistory, renderMarkdown } from '../src/index.js';

let dir: string; let db: QueueDatabase; let engine: QueueEngine;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'aq-export-')); db = new QueueDatabase(join(dir, 't.db')); engine = new QueueEngine(db); });
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe('export', () => {
  it('builds history and renders markdown', () => {
    const t = engine.enqueue({ title: 'Export test', description: 'desc', budgetUsd: 1 });
    engine.dequeue();
    engine.complete(t.id, 'done');
    engine.recordCost(t.id, { inputTokens: 10, outputTokens: 5, costUsd: 0.01 });
    const h = buildHistory(db);
    expect(h.totalTasks).toBe(1);
    expect(h.totalCostUsd).toBeCloseTo(0.01);
    expect(h.tasks[0].runs.length).toBe(1);
    const md = renderMarkdown(h);
    expect(md).toContain('# AgentQueue Run History');
    expect(md).toContain('Export test');
    expect(md).toContain('### Runs');
    expect(md).toContain('### Costs');
  });

  it('filters by status', () => {
    engine.enqueue({ title: 'A' });
    engine.enqueue({ title: 'B' });
    const h = buildHistory(db, { status: 'queued' });
    expect(h.totalTasks).toBe(2);
  });
});
