import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './api.js';
import type { FastifyInstance } from 'fastify';
import type { QueueDatabase } from '@agentqueue/core';

describe('web api', () => {
  let app: FastifyInstance;
  let db: QueueDatabase;

  beforeEach(async () => {
    const built = buildApp({ dbPath: ':memory:' });
    app = built.app; db = built.db;
    await app.ready();
  });
  afterEach(async () => { await app.close(); db.close(); });

  it('creates, lists, fetches a task', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'Test task', priority: 1, riskLevel: 'high', budgetUsd: 1.5 } });
    expect(create.statusCode).toBe(201);
    const { task } = create.json();
    expect(task.title).toBe('Test task');

    const list = await app.inject({ method: 'GET', url: '/api/tasks' });
    expect(list.json().tasks).toHaveLength(1);

    const detail = await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` });
    expect(detail.json().task.id).toBe(task.id);
    expect(detail.json().costSummary.budgetUsd).toBe(1.5);
  });

  it('rejects empty title', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: '  ' } });
    expect(res.statusCode).toBe(400);
  });

  it('runs full lifecycle: enqueue -> dequeue -> complete', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'Lifecycle' } });
    const { task } = create.json();
    const dq = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/dequeue` });
    expect(dq.statusCode).toBe(200);
    const cp = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/complete`, payload: { output: 'done' } });
    expect(cp.json().task.status).toBe('completed');
  });

  it('records cost and reports summary', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'Costed', budgetUsd: 1 } });
    const { task } = create.json();
    await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/dequeue` });
    const res = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/cost`, payload: { inputTokens: 100, outputTokens: 50, costUsd: 0.25, model: 'gpt-x' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().costSummary.totalUsd).toBe(0.25);
  });

  it('replays and returns diff', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'Replay me' } });
    const { task } = create.json();
    await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/dequeue` });
    const res = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/replay`, payload: { output: 'new' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().diff.outputDiff.changed).toBe(true);
  });

  it('health endpoint identifies the service', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.json()).toEqual({ ok: true, service: 'agentqueue' });
  });

  it('unknown api routes return JSON 404 and no static dir means 404 for /', async () => {
    const api404 = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(api404.statusCode).toBe(404);
    expect(api404.json().error).toBe('not found');
    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(404);
  });

  it('approval flow', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'Approve me' } });
    const { task } = create.json();
    await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/request-approval` });
    const res = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/approve`, payload: { reviewer: 'alice', comment: 'ok' } });
    expect(res.json().task.status).toBe('approved');
  });
});

describe('static dashboard serving', () => {
  let dir: string;
  let app: FastifyInstance;
  let db: QueueDatabase;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'aq-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1);');
    const built = buildApp({ dbPath: ':memory:', staticDir: dir });
    app = built.app; db = built.db;
    await app.ready();
  });
  afterEach(async () => { await app.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });

  it('serves index.html, assets and SPA fallback, but not for /api', async () => {
    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.headers['content-type']).toContain('text/html');
    expect(root.body).toContain('id="root"');

    const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(asset.headers['content-type']).toContain('javascript');
    expect(asset.body).toBe('console.log(1);');

    const spa = await app.inject({ method: 'GET', url: '/tasks/abc' });
    expect(spa.body).toContain('id="root"');

    const traversal = await app.inject({ method: 'GET', url: '/../package.json' });
    expect(traversal.body).toContain('id="root"');

    const api = await app.inject({ method: 'GET', url: '/api/unknown' });
    expect(api.statusCode).toBe(404);

    const list = await app.inject({ method: 'GET', url: '/api/tasks' });
    expect(list.json().tasks).toEqual([]);
  });
});
