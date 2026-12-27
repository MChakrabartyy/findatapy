export type Value = string | number | null;

/** The small part of SQLite the app needs. Node and Cloudflare each supply one, so the app runs on either. */
export interface Db {
  all<T = Record<string, Value>>(sql: string, ...params: Value[]): T[];
  run(sql: string, ...params: Value[]): void;
  /** Bytes on disk. */
  size(): number;
  transaction<T>(work: () => T): T;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS comparisons (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, before_series TEXT NOT NULL, after_series TEXT NOT NULL,
    delete_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS comparisons_expiry ON comparisons (expires_at)`,
  `CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (workspace_id, name))`,
  `CREATE TABLE IF NOT EXISTS versions (
    dataset_id TEXT NOT NULL REFERENCES datasets (id) ON DELETE CASCADE, number INTEGER NOT NULL,
    label TEXT NOT NULL, received_at TEXT NOT NULL, series TEXT NOT NULL, row_count INTEGER NOT NULL, content_hash TEXT NOT NULL,
    PRIMARY KEY (dataset_id, number))`,
  `CREATE TABLE IF NOT EXISTS filings_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, who, action))`,
];
export const migrate = (db: Db) => { for (const sql of SCHEMA) db.run(sql); };
