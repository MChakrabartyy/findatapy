import { compareSeries } from '../engine/compare.ts';
import type { Report, Row, Series, SeriesKind } from '../engine/types.ts';
import { migrate, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { DAILY, STORAGE, type Action } from './limits.ts';

export const LIMITS = { rows: 20_000, versions: 20, datasets: 50, bytes: 5_000_000, reportDays: 90, figureRows: 2_000 };

type Packed = [date: string, value: number | null, line: number, places: number];
const pack = (s: Series) => JSON.stringify({ name: s.name, column: s.column, rows: s.rows.map((r): Packed => [r.date, r.value, r.line, r.places]) });
const unpack = (text: string): Series => {
  const s = JSON.parse(text) as { name: string; column: string; rows: Packed[] };
  return { ...s, rows: s.rows.map(([date, value, line, places]): Row => ({ date, value, line, places })) };
};

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function randomId(length: number): string {
  let out = '';
  // Bytes past the last full multiple are dropped, so every letter is equally likely.
  while (out.length < length) for (const b of crypto.getRandomValues(new Uint8Array(length)))
    if (b < 256 - (256 % LETTERS.length) && out.length < length) out += LETTERS[b % LETTERS.length];
  return out;
}
export async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface Comparison { id: string; kind: SeriesKind; before: Series; after: Series; createdAt: string; expiresAt: string }
export interface Dataset { id: string; name: string; kind: SeriesKind; createdAt: string; versions: Version[] }
export interface Version { number: number; label: string; receivedAt: string; rows: number }

interface DatasetRow { id: string; name: string; kind: SeriesKind; created_at: string }
interface VersionRow { number: number; label: string; received_at: string; row_count: number; series: string; content_hash: string }

export class Store {
  private db: Db;
  private now: () => Date;
  constructor(db: Db, now: () => Date = () => new Date()) { this.db = db; this.now = now; migrate(db); }

  /** Counts one action against a visitor's day and everyone's day, and refuses it when either is spent. */
  async spend(who: string, action: Action) {
    const day = this.now().toISOString().slice(0, 10), person = (await hash(`${day}/${who}`)).slice(0, 24), limit = DAILY[action];
    this.db.transaction(() => {
      const used = (w: string) => this.db.all<{ used: number }>('SELECT used FROM usage WHERE day = ? AND who = ? AND action = ?', day, w, action)[0]?.used ?? 0;
      if (used(person) >= limit.each) throw new ApiError(429, 'daily_limit', `You have reached today's limit of ${limit.each} ${limit.name}. It resets at midnight UTC.`);
      if (used('all') >= limit.all) throw new ApiError(503, 'busy', `Printshift has reached its limit of ${limit.name} for today. Comparing files in your browser still works.`);
      if (limit.stores && this.db.size() > STORAGE) throw new ApiError(503, 'storage_full', 'Printshift cannot save anything new right now. Comparing files in your browser still works.');
      this.db.run('DELETE FROM usage WHERE day < ?', day);
      for (const w of [person, 'all']) this.db.run('INSERT INTO usage VALUES (?, ?, ?, 1) ON CONFLICT (day, who, action) DO UPDATE SET used = used + 1', day, w, action);
    });
  }

  // Shared reports

  async addComparison(before: Series, after: Series, kind: SeriesKind) {
    const id = randomId(12), deleteToken = randomId(32), now = this.now();
    const expires = new Date(now.getTime() + LIMITS.reportDays * 86_400_000);
    const tokenHash = await hash(deleteToken);
    this.db.run('DELETE FROM comparisons WHERE expires_at <= ?', now.toISOString());
    this.db.run('INSERT INTO comparisons VALUES (?, ?, ?, ?, ?, ?, ?)', id, kind, pack(before), pack(after), tokenHash, now.toISOString(), expires.toISOString());
    return { id, deleteToken, expiresAt: expires.toISOString() };
  }
  comparison(id: string): Comparison {
    const [row] = this.db.all<{ id: string; kind: SeriesKind; before_series: string; after_series: string; created_at: string; expires_at: string }>(
      'SELECT * FROM comparisons WHERE id = ? AND expires_at > ?', id, this.now().toISOString());
    if (!row) throw notFound('That report');
    return { id: row.id, kind: row.kind, before: unpack(row.before_series), after: unpack(row.after_series), createdAt: row.created_at, expiresAt: row.expires_at };
  }
  async deleteComparison(id: string, token: string) {
    const tokenHash = await hash(token);
    if (!this.db.all('SELECT id FROM comparisons WHERE id = ? AND delete_hash = ?', id, tokenHash).length) throw notFound('A report with that delete token');
    this.db.run('DELETE FROM comparisons WHERE id = ?', id);
  }

  // Workspaces. The key is shown once and only its hash is kept.

  async addWorkspace() {
    const key = `ps_${randomId(32)}`, id = randomId(12), keyHash = await hash(key);
    this.db.run('INSERT INTO workspaces VALUES (?, ?, ?)', id, keyHash, this.now().toISOString());
    return { id, key };
  }
  async workspace(key: string | null): Promise<string> {
    if (!key) throw new ApiError(401, 'key_required', 'Send your workspace key as "Authorization: Bearer ps_...".');
    const [row] = this.db.all<{ id: string }>('SELECT id FROM workspaces WHERE key_hash = ?', await hash(key));
    if (!row) throw new ApiError(401, 'key_unknown', 'That workspace key is not valid.');
    return row.id;
  }
  deleteWorkspace(id: string) {
    this.db.transaction(() => {
      this.db.run('DELETE FROM versions WHERE dataset_id IN (SELECT id FROM datasets WHERE workspace_id = ?)', id);
      this.db.run('DELETE FROM datasets WHERE workspace_id = ?', id);
      this.db.run('DELETE FROM workspaces WHERE id = ?', id);
    });
  }

  // Datasets. A saved version is never edited, only added or deleted with its dataset.

  datasets(workspace: string): Dataset[] {
    return this.db.all<DatasetRow>('SELECT id, name, kind, created_at FROM datasets WHERE workspace_id = ? ORDER BY name', workspace).map(d => this.withVersions(d));
  }
  dataset(workspace: string, id: string): Dataset {
    const [row] = this.db.all<DatasetRow>('SELECT id, name, kind, created_at FROM datasets WHERE workspace_id = ? AND id = ?', workspace, id);
    if (!row) throw notFound('That dataset');
    return this.withVersions(row);
  }
  private withVersions(d: DatasetRow): Dataset {
    const versions = this.db.all<VersionRow>('SELECT number, label, received_at, row_count FROM versions WHERE dataset_id = ? ORDER BY number', d.id)
      .map(v => ({ number: v.number, label: v.label, receivedAt: v.received_at, rows: v.row_count }));
    return { id: d.id, name: d.name, kind: d.kind, createdAt: d.created_at, versions };
  }
  addDataset(workspace: string, name: string, kind: SeriesKind): Dataset {
    return this.db.transaction(() => {
      if (this.db.all('SELECT id FROM datasets WHERE workspace_id = ? AND name = ?', workspace, name).length)
        throw new ApiError(409, 'name_taken', `You already have a dataset called "${name}".`);
      if (this.db.all('SELECT id FROM datasets WHERE workspace_id = ?', workspace).length >= LIMITS.datasets)
        throw new ApiError(409, 'dataset_limit', `A workspace holds up to ${LIMITS.datasets} datasets. Delete one to add another.`);
      const id = randomId(12);
      this.db.run('INSERT INTO datasets VALUES (?, ?, ?, ?, ?)', id, workspace, name, kind, this.now().toISOString());
      return this.dataset(workspace, id);
    });
  }
  deleteDataset(workspace: string, id: string) {
    this.dataset(workspace, id);
    this.db.transaction(() => {
      this.db.run('DELETE FROM versions WHERE dataset_id = ?', id);
      this.db.run('DELETE FROM datasets WHERE id = ?', id);
    });
  }
  /** Saves a version, unless it holds exactly what the newest version holds. */
  async addVersion(workspace: string, id: string, series: Series, label?: string, receivedAt?: string): Promise<{ version: Version; saved: boolean }> {
    const content = await hash(JSON.stringify(series.rows.map(r => [r.date, r.value])));
    return this.db.transaction(() => {
      const { versions } = this.dataset(workspace, id), last = versions.at(-1);
      const received = receivedAt ?? this.now().toISOString().slice(0, 10);
      if (last) {
        const [row] = this.db.all<VersionRow>('SELECT content_hash FROM versions WHERE dataset_id = ? AND number = ?', id, last.number);
        if (row!.content_hash === content) return { version: last, saved: false };
        if (received < last.receivedAt) throw new ApiError(409, 'out_of_order', `The newest version is dated ${last.receivedAt}. Add versions in the order you received them.`);
        if (versions.length >= LIMITS.versions) throw new ApiError(409, 'version_limit', `A dataset holds up to ${LIMITS.versions} versions.`);
      }
      const number = (last?.number ?? 0) + 1;
      const version: Version = { number, label: label || `Version ${number}`, receivedAt: received, rows: series.rows.length };
      this.db.run('INSERT INTO versions VALUES (?, ?, ?, ?, ?, ?, ?)', id, number, version.label, received, pack(series), version.rows, content);
      return { version, saved: true };
    });
  }
  private versionRow(id: string, number: number): VersionRow {
    const [row] = this.db.all<VersionRow>('SELECT * FROM versions WHERE dataset_id = ? AND number = ?', id, number);
    if (!row) throw notFound(`Version ${number}`);
    return row;
  }
  version(workspace: string, id: string, number: number): Series {
    this.dataset(workspace, id);
    const row = this.versionRow(id, number);
    return { ...unpack(row.series), name: row.label };
  }
  /** The version you held on a given day. */
  asOf(workspace: string, id: string, date: string): { version: Version; series: Series } {
    const version = this.dataset(workspace, id).versions.filter(v => v.receivedAt <= date).at(-1);
    if (!version) throw new ApiError(404, 'not_found', `You had no version of this dataset on ${date}.`);
    return { version, series: this.version(workspace, id, version.number) };
  }
  compareVersions(workspace: string, id: string, from?: number, to?: number): { from: Version; to: Version; before: Series; after: Series; report: Report } {
    const { versions, kind } = this.dataset(workspace, id);
    if (versions.length < 2 && (!from || !to)) throw new ApiError(409, 'one_version', 'Add a second version to compare.');
    const b = from ?? versions.at(-2)!.number, a = to ?? versions.at(-1)!.number;
    const before = this.version(workspace, id, b), after = this.version(workspace, id, a);
    const find = (n: number) => versions.find(v => v.number === n)!;
    return { from: find(b), to: find(a), before, after, report: compareSeries(before, after, kind) };
  }
  /** Every value the dataset has given for one date, version by version. */
  history(workspace: string, id: string, date: string) {
    return this.dataset(workspace, id).versions.map(v => {
      const row = this.version(workspace, id, v.number).rows.find(r => r.date === date);
      return { version: v.number, label: v.label, receivedAt: v.receivedAt, present: !!row, value: row?.value ?? null };
    });
  }

  // Company filings, kept so that a slow or missing source does not take the pages down.

  cached(key: string): { body: string; fetchedAt: number } | null {
    const [row] = this.db.all<{ body: string; fetched_at: number }>('SELECT body, fetched_at FROM filings_cache WHERE key = ?', key);
    return row ? { body: row.body, fetchedAt: row.fetched_at } : null;
  }
  cache(key: string, body: string) {
    this.db.run('INSERT INTO filings_cache VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at', key, body, this.now().getTime());
  }
}
