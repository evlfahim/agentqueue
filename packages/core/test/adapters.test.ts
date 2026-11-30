import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QueueDatabase } from '../src/storage/database.js';
import { QueueEngine } from '../src/queue/engine.js';
import { CliAgentAdapter, parseCommandLine } from '../src/adapters/cli-agent.js';

let dir: string;
let db: QueueDatabase;
let engine: QueueEngine;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aq-adapter-'));
  db = new QueueDatabase(join(dir, 'test.db'));
  engine = new QueueEngine(db);
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe('parseCommandLine', () => {
  it('splits and handles quotes', () => {
    expect(parseCommandLine(`agent "fix the bug" 'run tests'`)).toEqual(['agent', 'fix the bug', 'run tests']);
  });
});

describe('CliAgentAdapter', () => {
  it('enqueues from a raw command line', () => {
    const adapter = new CliAgentAdapter(engine);
    const task = adapter.enqueueFromCommand(`my-agent "fix the bug" --verbose`);
    expect(task.title).toBe('fix the bug --verbose');
    expect(task.status).toBe('queued');
    expect(task.description).toContain('command: my-agent "fix the bug" --verbose');
  });

  it('enqueues from a structured request', () => {
    const adapter = new CliAgentAdapter(engine);
    const task = adapter.enqueue({ title: 'run tests', command: 'my-agent run tests', riskLevel: 'low' });
    expect(task.title).toBe('run tests');
    expect(task.riskLevel).toBe('low');
  });

  it('rejects empty title', () => {
    const adapter = new CliAgentAdapter(engine);
    expect(() => adapter.enqueue({ title: '  ' })).toThrow('title is required');
  });
});
