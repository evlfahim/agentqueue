import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/cli.js';

let dir: string;
let db: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentqueue-cli-'));
  db = join(dir, 'test.db');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function capture(): { lines: string[]; out: (s: string) => void } {
  const lines: string[] = [];
  return { lines, out: (s: string) => lines.push(s) };
}

describe('cli', () => {
  it('enqueues and lists a task', async () => {
    const c = capture();
    expect(run(['enqueue', '--title', 'hello', '--db', db], c.out)).toBe(0);
    expect(c.lines[0]).toMatch(/Enqueued/);
    const c2 = capture();
    expect(run(['list', '--db', db], c2.out)).toBe(0);
    expect(c2.lines.join('\n')).toMatch(/hello/);
  });

  it('shows a task with json output', async () => {
    const c = capture();
    run(['enqueue', '--title', 'json-task', '--db', db], c.out);
    const id = c.lines[0].match(/Enqueued ([0-9a-f-]+)/)![1];
    const c2 = capture();
    expect(run(['show', id, '--json', '--db', db], c2.out)).toBe(0);
    const parsed = JSON.parse(c2.lines.join('\n'));
    expect(parsed.task.title).toBe('json-task');
  });

  it('approves a pending_approval task', async () => {
    const c = capture();
    run(['enqueue', '--title', 'needs-approval', '--db', db], c.out);
    const id = c.lines[0].match(/Enqueued ([0-9a-f-]+)/)![1];
    // move to pending_approval via core
    const { QueueDatabase, QueueEngine } = await import('@agentqueue/core');
    const db2 = new QueueDatabase(db);
    const eng = new QueueEngine(db2);
    eng.dequeue();
    eng.requestApproval(id);
    db2.close();
    const c2 = capture();
    expect(run(['approve', id, '--reviewer', 'tester', '--db', db], c2.out)).toBe(0);
    expect(c2.lines[0]).toMatch(/Approved/);
  });

  it('replays a task', async () => {
    const c = capture();
    run(['enqueue', '--title', 'replay-me', '--db', db], c.out);
    const id = c.lines[0].match(/Enqueued ([0-9a-f-]+)/)![1];
    const { QueueDatabase, QueueEngine } = await import('@agentqueue/core');
    const db2 = new QueueDatabase(db);
    const eng = new QueueEngine(db2);
    eng.dequeue();
    db2.close();
    const c2 = capture();
    expect(run(['replay', id, '--output', 'done', '--db', db], c2.out)).toBe(0);
    expect(c2.lines[0]).toMatch(/Replayed/);
  });

  it('returns error code 1 on missing title', async () => {
    const c = capture();
    expect(run(['enqueue', '--db', db], c.out)).toBe(1);
  });
});

describe('enqueue-command', () => {
  it('enqueues from a raw command line', async () => {
    const { execFileSync } = await import('node:child_process');
    const db = join(tmpdir(), `aq-cli-cmd-${Date.now()}.db`);
    const out = execFileSync('node', ['dist/cli.js', 'enqueue-command', 'my-agent', 'fix', 'the', 'bug', '--db', db], { encoding: 'utf8' });
    expect(out).toContain('Enqueued');
    const list = execFileSync('node', ['dist/cli.js', 'list', '--db', db, '--json'], { encoding: 'utf8' });
    expect(JSON.parse(list)[0].title).toBe('fix the bug');
    rmSync(db, { force: true });
  });
});

describe('export', () => {
  it('exports markdown and json', () => {
    const c = capture();
    expect(run(['enqueue', '--title', 'Export me', '--db', db], c.out)).toBe(0);
    const md = capture();
    expect(run(['export', '--db', db], md.out)).toBe(0);
    expect(md.lines.join('\n')).toContain('# AgentQueue Run History');
    const j = capture();
    expect(run(['export', '--format', 'json', '--db', db], j.out)).toBe(0);
    const parsed = JSON.parse(j.lines.join('\n'));
    expect(parsed.totalTasks).toBe(1);
  });
});

describe('dequeue command', () => {
  it('dequeues the next queued task', async () => {
    const c = capture();
    run(['enqueue', '--title', 'first', '--db', db], c.out);
    const c2 = capture();
    expect(run(['dequeue', '--db', db], c2.out)).toBe(0);
    expect(c2.lines[0]).toMatch(/Dequeued .* first/);
    const c3 = capture();
    expect(run(['dequeue', '--db', db], c3.out)).toBe(0);
    expect(c3.lines[0]).toMatch(/no queued tasks/);
  });
});

describe('--status validation', () => {
  it('rejects invalid --status in list', () => {
    const c = capture();
    expect(run(['list', '--status', 'bogus', '--db', db], c.out)).toBe(1);
  });
  it('rejects invalid --status in export', () => {
    const c = capture();
    expect(run(['export', '--status', 'bogus', '--db', db], c.out)).toBe(1);
  });
  it('accepts a valid --status in list and export', () => {
    const c = capture();
    expect(run(['list', '--status', 'queued', '--db', db], c.out)).toBe(0);
    const c2 = capture();
    expect(run(['export', '--status', 'queued', '--db', db], c2.out)).toBe(0);
  });
});

describe('approve/replay error hints', () => {
  it('approve on queued task hints at requestApproval', () => {
    const c = capture();
    run(['enqueue', '--title', 'queued-task', '--db', db], c.out);
    const id = c.lines[0].match(/Enqueued ([0-9a-f-]+)/)![1];
    const errs: string[] = [];
    const origErr = console.error;
    console.error = (m: string) => errs.push(m);
    try {
      expect(run(['approve', id, '--reviewer', 'tester', '--db', db], capture().out)).toBe(1);
    } finally { console.error = origErr; }
    expect(errs.join('\n')).toMatch(/request approval/i);
  });

  it('replay before dequeue hints at dequeue', () => {
    const c = capture();
    run(['enqueue', '--title', 'no-run', '--db', db], c.out);
    const id = c.lines[0].match(/Enqueued ([0-9a-f-]+)/)![1];
    const errs: string[] = [];
    const origErr = console.error;
    console.error = (m: string) => errs.push(m);
    try {
      expect(run(['replay', id, '--db', db], capture().out)).toBe(1);
    } finally { console.error = origErr; }
    expect(errs.join('\n')).toMatch(/dequeue/i);
  });
});
