import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';

export function openSqlite(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  return {
    all: <T,>(sql: string, ...params: (string | number | null)[]) => db.prepare(sql).all(...params) as T[],
    run: (sql, ...params) => { db.prepare(sql).run(...params); },
    size: () => { const [r] = db.prepare('SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()').all() as { bytes: number }[]; return r!.bytes; },
    transaction: work => {
      db.exec('BEGIN IMMEDIATE');
      try { const out = work(); db.exec('COMMIT'); return out; } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
}
