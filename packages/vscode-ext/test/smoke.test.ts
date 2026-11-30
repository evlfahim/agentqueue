import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { QueueService } from '../src/queue-service.js';

let dir: string;
let dbPath: string;
let svc: QueueService;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentqueue-vscode-'));
  dbPath = path.join(dir, 'test.db');
  svc = new QueueService(dbPath);
});

afterEach(() => {
  svc.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('QueueService', () => {
  it('enqueues and counts tasks', () => {
    svc.enqueue('task one');
    svc.enqueue('task two');
    const c = svc.counts();
    expect(c.queued).toBe(2);
    expect(c.total).toBe(2);
  });

  it('approves pending tasks', () => {
    const t = svc.enqueue('needs approval');
    svc.requestApproval(t.id);
    expect(svc.pendingApprovals().map(x => x.id)).toContain(t.id);
    svc.approve(t.id, 'tester');
    expect(svc.get(t.id)!.status).toBe('approved');
  });

  it('replays a task with a run', () => {
    const t = svc.enqueue('replay me');
    svc.dequeue();
    const r = svc.replay(t.id);
    expect(r.runId).toBeTruthy();
  });
});
