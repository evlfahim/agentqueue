import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { QueueDatabase, QueueEngine } from '@agentqueue/core';
import type { TaskStatus } from '@agentqueue/core';

export interface ApiOptions {
  dbPath?: string;
  /** Directory with the built dashboard (vite build output). Served for non-/api GETs if it exists. */
  staticDir?: string;
}

export const SERVICE_NAME = 'agentqueue';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

export function buildApp(opts: ApiOptions = {}): { app: FastifyInstance; engine: QueueEngine; db: QueueDatabase } {
  const db = new QueueDatabase(opts.dbPath ?? ':memory:');
  const engine = new QueueEngine(db);
  const app = Fastify({ logger: false });

  app.get('/api/health', async () => ({ ok: true, service: SERVICE_NAME }));

  const staticRoot = opts.staticDir ? resolve(opts.staticDir) : null;
  app.setNotFoundHandler((req, reply) => {
    const rawPath = req.url.split('?')[0] ?? '/';
    let urlPath: string;
    try { urlPath = decodeURIComponent(rawPath); } catch { urlPath = rawPath; }
    if (req.method !== 'GET' || urlPath.startsWith('/api') || !staticRoot) {
      return reply.code(404).send({ error: 'not found' });
    }
    const indexFile = join(staticRoot, 'index.html');
    let file = resolve(staticRoot, '.' + urlPath);
    const inside = file === staticRoot || file.startsWith(staticRoot + sep);
    if (!inside || !existsSync(file) || !statSync(file).isFile()) file = indexFile; // SPA fallback
    if (!existsSync(file)) {
      return reply.code(404).send({ error: 'dashboard not built; run `pnpm build` in packages/web or use `pnpm dev`' });
    }
    return reply.type(MIME[extname(file)] ?? 'application/octet-stream').send(readFileSync(file));
  });

  app.get('/api/tasks', async (req) => {
    const q = req.query as { status?: string; limit?: string; offset?: string };
    const status = q.status as TaskStatus | undefined;
    const limit = q.limit ? Number(q.limit) : 100;
    const offset = q.offset ? Number(q.offset) : 0;
    const tasks = engine.list({ status: status || undefined, limit, offset });
    return { tasks };
  });

  app.get('/api/tasks/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const task = engine.get(id);
    if (!task) return reply.code(404).send({ error: 'not found' });
    const runs = db.listRuns(id);
    const costs = db.listCosts(id);
    const events = db.listEvents(id);
    const approvals = db.listApprovals(id);
    const costSummary = engine.costSummary(id);
    let replayDiff = null;
    try { replayDiff = engine.replayDiff(id); } catch { replayDiff = null; }
    return { task, runs, costs, events, approvals, costSummary, replayDiff };
  });

  app.post('/api/tasks', async (req, reply) => {
    const body = req.body as { title?: string; description?: string; priority?: number; riskLevel?: 'low'|'medium'|'high'; budgetUsd?: number | null };
    if (!body?.title?.trim()) return reply.code(400).send({ error: 'title is required' });
    const task = engine.enqueue({
      title: body.title, description: body.description, priority: body.priority,
      riskLevel: body.riskLevel, budgetUsd: body.budgetUsd ?? null,
    });
    return reply.code(201).send({ task });
  });

  app.post('/api/tasks/:id/dequeue', async (req, reply) => {
    const { id } = req.params as { id: string };
    const task = engine.get(id);
    if (!task) return reply.code(404).send({ error: 'not found' });
    // dequeue picks the head; if it's not this task, fail with hint
    const result = engine.dequeue();
    if (!result) return reply.code(409).send({ error: 'queue empty' });
    if (result.task.id !== id) return reply.code(409).send({ error: `head task is ${result.task.id}, not ${id}`, head: result.task });
    return { task: result.task, run: result.run };
  });

  app.post('/api/tasks/:id/complete', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { output?: string };
    try { return { task: engine.complete(id, body.output) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/fail', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { error?: string };
    try { return { task: engine.fail(id, body.error ?? 'failed') }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/pause', async (req, reply) => {
    const { id } = req.params as { id: string };
    try { return { task: engine.pause(id) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/resume', async (req, reply) => {
    const { id } = req.params as { id: string };
    try { return { task: engine.resume(id) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/cancel', async (req, reply) => {
    const { id } = req.params as { id: string };
    try { return { task: engine.cancel(id) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/request-approval', async (req, reply) => {
    const { id } = req.params as { id: string };
    try { return { task: engine.requestApproval(id) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/approve', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { reviewer?: string; comment?: string };
    if (!body.reviewer?.trim()) return reply.code(400).send({ error: 'reviewer is required' });
    try { return { task: engine.approve(id, { reviewer: body.reviewer, comment: body.comment }) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/reject', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { reviewer?: string; comment?: string };
    if (!body.reviewer?.trim()) return reply.code(400).send({ error: 'reviewer is required' });
    try { return { task: engine.reject(id, { reviewer: body.reviewer, comment: body.comment }) }; }
    catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/cost', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as { inputTokens?: number; outputTokens?: number; costUsd?: number; model?: string; runId?: string };
    if (body?.inputTokens == null || body?.outputTokens == null || body?.costUsd == null) {
      return reply.code(400).send({ error: 'inputTokens, outputTokens and costUsd are required' });
    }
    try {
      const cost = engine.recordCost(id, { runId: body.runId, inputTokens: body.inputTokens, outputTokens: body.outputTokens, costUsd: body.costUsd, model: body.model });
      return { cost, costSummary: engine.costSummary(id) };
    } catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  app.post('/api/tasks/:id/replay', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { output?: string; envSnapshot?: Record<string, unknown> };
    try {
      const result = engine.replay(id, { output: body.output, envSnapshot: body.envSnapshot });
      return { replay: result, diff: engine.replayDiff(id, result.run.id) };
    } catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
  });

  return { app, engine, db };
}
