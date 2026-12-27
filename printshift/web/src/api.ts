import type { Cause, Change, Report, Series, SeriesKind } from '../../src/engine/types.ts';
import type { Dataset, Version } from '../../src/server/store.ts';

export class RequestError extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }

async function call<T>(method: string, path: string, options: { body?: unknown; key?: string; signal?: AbortSignal } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method, signal: options.signal, body: options.body === undefined ? undefined : JSON.stringify(options.body),
      headers: { ...(options.body !== undefined && { 'Content-Type': 'application/json' }), ...(options.key && { Authorization: `Bearer ${options.key}` }) },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new RequestError('Printshift could not be reached. Check your connection and try again.', 0);
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null) as { error?: { message: string } } | null;
  if (!response.ok || !body) throw new RequestError(body?.error?.message ?? 'The server gave an answer this page could not read. Try again in a minute.', response.status);
  return body as T;
}

export interface Filed { period: string; value: number; form: string; filed: string; url: string }
export interface CompanyComparison {
  company: string; measure: { name: string; unit: string }; fetched_at: string; stale: boolean;
  report: Report; before: Series; after: Series; newPeriods: number; sources: Record<string, { before: Filed; after: Filed }>;
}
export type { Cause, Change, Dataset, Report, Series, SeriesKind, Version };

const csv = (s: Series) => `date,value\n${s.rows.map(r => `${r.date},${r.value === null ? '' : r.value.toFixed(Math.min(20, Math.max(0, r.places)))}`).join('\n')}`;
const file = (s: Series) => ({ csv: csv(s), name: s.name.slice(0, 120) });

export const share = (before: Series, after: Series, kind: SeriesKind) =>
  call<{ id: string; delete_token: string; expires_at: string }>('POST', '/v1/comparisons', { body: { before: file(before), after: file(after), kind } });
export const unshare = (id: string, token: string) => call<void>('DELETE', `/v1/comparisons/${id}`, { key: token });
export const shared = (id: string, signal: AbortSignal) => call<{ kind: SeriesKind; before: Series; after: Series }>('GET', `/v1/comparisons/${encodeURIComponent(id)}/series`, { signal });
export const company = (ticker: string, measure: string, query: URLSearchParams, signal: AbortSignal) =>
  call<CompanyComparison>('GET', `/v1/companies/${encodeURIComponent(ticker)}/${encodeURIComponent(measure)}/compare?${query}`, { signal });

export const library = {
  create: () => call<{ id: string; key: string }>('POST', '/v1/workspaces'),
  remove: (key: string) => call<void>('DELETE', '/v1/workspace', { key }),
  datasets: (key: string, signal?: AbortSignal) => call<{ datasets: Dataset[] }>('GET', '/v1/datasets', { key, signal }).then(r => r.datasets),
  add: (key: string, name: string, kind: SeriesKind) => call<Dataset>('POST', '/v1/datasets', { key, body: { name, kind } }),
  dataset: (key: string, id: string, signal?: AbortSignal) => call<Dataset>('GET', `/v1/datasets/${encodeURIComponent(id)}`, { key, signal }),
  removeDataset: (key: string, id: string) => call<void>('DELETE', `/v1/datasets/${id}`, { key }),
  addVersion: (key: string, id: string, series: Series, label: string, received_at: string) =>
    call<{ version: Version; saved: boolean }>('POST', `/v1/datasets/${id}/versions`, { key, body: { csv: csv(series), label: label || undefined, received_at } }),
  compare: (key: string, id: string, from: number, to: number, signal: AbortSignal) =>
    call<{ before: Series; after: Series }>('GET', `/v1/datasets/${id}/compare?from=${from}&to=${to}`, { key, signal }),
  history: (key: string, id: string, date: string) =>
    call<{ history: { version: number; label: string; receivedAt: string; present: boolean; value: number | null }[] }>('GET', `/v1/datasets/${id}/history/${date}`, { key }).then(r => r.history),
};
