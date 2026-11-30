import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './api.js';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.AGENTQUEUE_PORT ?? process.env.PORT ?? 4747);
const dbPath = process.env.AGENTQUEUE_DB ?? './agentqueue.db';
const staticDir = resolve(here, '../dist');

const { app, db } = buildApp({ dbPath, staticDir });

app.listen({ port, host: '127.0.0.1' }).then(() => {
  console.log(`AgentQueue API listening on http://127.0.0.1:${port} (db: ${dbPath}, static: ${staticDir})`);
}).catch((err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use by another process. Set AGENTQUEUE_PORT to a free port.`);
  } else {
    console.error(err);
  }
  db.close();
  process.exit(1);
});

process.on('SIGINT', () => { db.close(); process.exit(0); });
process.on('SIGTERM', () => { db.close(); process.exit(0); });
