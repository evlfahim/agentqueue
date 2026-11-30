import type Database from 'better-sqlite3';
import { MIGRATIONS } from './migrations.js';

export function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: number }>).map(r => r.id),
  );
  const insert = db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)');
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    const run = db.transaction(() => {
      db.exec(m.sql);
      insert.run(m.id, m.name, new Date().toISOString());
    });
    run();
  }
}

export function currentMigration(db: Database.Database): number {
  const row = db.prepare('SELECT MAX(id) AS max_id FROM schema_migrations').get() as { max_id: number | null };
  return row?.max_id ?? 0;
}
