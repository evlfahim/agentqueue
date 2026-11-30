import { buildApp } from './api.js';

const port = Number(process.env.PORT ?? 4321);
const dbPath = process.env.AGENTQUEUE_DB ?? './agentqueue.db';

const { app, db } = buildApp({ dbPath });

app.listen({ port, host: '127.0.0.1' }).then(() => {
  console.log(`AgentQueue API listening on http://127.0.0.1:${port} (db: ${dbPath})`);
}).catch((err) => { console.error(err); process.exit(1); });

process.on('SIGINT', () => { db.close(); process.exit(0); });
process.on('SIGTERM', () => { db.close(); process.exit(0); });
