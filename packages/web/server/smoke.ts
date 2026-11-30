// Live smoke test: starts the real server on a random free port (avoids clashes
// with other local apps), exercises the JSON API over HTTP, then exits.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp, SERVICE_NAME } from './api.js';

const here = dirname(fileURLToPath(import.meta.url));
const { app, db } = buildApp({ dbPath: ':memory:', staticDir: resolve(here, '../dist') });

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`smoke failed: ${msg}`);
  console.log(`ok - ${msg}`);
}

async function main(): Promise<void> {
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;
  console.log(`smoke server on ${base}`);

  const health = await (await fetch(`${base}/api/health`)).json() as { service: string };
  check(health.service === SERVICE_NAME, 'GET /api/health identifies agentqueue');

  const created = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'smoke task', budgetUsd: 1 }),
  });
  check(created.status === 201, 'POST /api/tasks returns 201');
  const { task } = await created.json() as { task: { id: string } };

  const list = await (await fetch(`${base}/api/tasks`)).json() as { tasks: unknown[] };
  check(Array.isArray(list.tasks) && list.tasks.length === 1, 'GET /api/tasks returns JSON list');

  const detail = await (await fetch(`${base}/api/tasks/${task.id}`)).json() as { task: { id: string } };
  check(detail.task.id === task.id, 'GET /api/tasks/:id returns detail');

  const missing = await fetch(`${base}/api/nope`);
  check(missing.status === 404, 'unknown /api route is JSON 404');

  const root = await fetch(`${base}/`);
  check(root.status === 200 || root.status === 404, `GET / responds (${root.status}; 200 when dist is built)`);
}

main()
  .then(async () => { await app.close(); db.close(); console.log('smoke passed'); process.exit(0); })
  .catch(async (e) => { console.error(e); await app.close(); db.close(); process.exit(1); });
