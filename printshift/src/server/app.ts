import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { compareSeries } from '../engine/compare.ts';
import { ParseError, parseCsv } from '../engine/parse.ts';
import type { Report, Series } from '../engine/types.ts';
import { COMPANIES, MEASURES } from './companies.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { Filings, compareFilings, factsOf, figuresAt, periodHistory } from './filings.ts';
import { mcpHandler } from './mcp.ts';
import { openapi } from './openapi.ts';
import * as shape from './schemas.ts';
import { visitor } from './limits.ts';
import { LIMITS, Store } from './store.ts';

export interface Options {
  db: Db;
  /** Tells visitors apart for the request limit. */
  client: (request: Request) => string;
  fetch?: typeof fetch;
  /** Sent to the SEC, which asks automated readers to say how to reach them. */
  secContact?: string;
  perMinute?: number;
}

export const seriesFrom = (f: z.output<typeof shape.file>, name: string): Series =>
  parseCsv(f.csv, { name: f.name ?? name, dateColumn: f.date_column, valueColumn: f.value_column, maxRows: LIMITS.rows });
/** Reported figures are tried against every split, which is slow on files no company could fill. */
export function checkFigures(kind: string, ...all: Series[]) {
  if (kind !== 'price' && all.some(s => s.rows.length > LIMITS.figureRows)) throw new ApiError(400, 'too_many_figures', `Reported figures and share counts can have up to ${LIMITS.figureRows.toLocaleString('en-US')} rows.`);
}
export const summary = ({ changes, ...rest }: Report) => rest;
export const bearer = (request: Request) => /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;

export function createApp(options: Options) {
  const store = new Store(options.db);
  const filings = new Filings(store, { fetch: options.fetch, contact: options.secContact });
  const mcp = mcpHandler(store, filings, request => who(request));
  const app = new Hono();

  const limit = options.perMinute ?? 60;
  const who = (request: Request) => visitor(options.client(request));
  let minute = 0, seen = new Map<string, number>();
  const count = (request: Request) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) { minute = now; seen = new Map(); }
    const key = who(request), used = (seen.get(key) ?? 0) + 1;
    seen.set(key, used);
    if (used > limit) throw new ApiError(429, 'too_many_requests', `The limit is ${limit} requests a minute. Wait a moment and try again.`);
  };

  // No CORS headers: other websites cannot spend this service's allowance through their visitors.
  app.use('*', async (c, next) => { count(c.req.raw); if (c.req.path !== '/v1/health' && c.req.path !== '/v1/openapi.json') await store.spend(who(c.req.raw), 'work'); await next(); c.header('Cache-Control', 'no-store'); c.header('X-Content-Type-Options', 'nosniff'); });
  app.use('*', bodyLimit({ maxSize: LIMITS.bytes * 2, onError: () => { throw new ApiError(413, 'too_large', 'Files can be up to 5 MB each.'); } }));
  app.notFound(c => c.json({ error: { code: 'not_found', message: 'There is nothing at this address. See /v1/openapi.json.' } }, 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      if (error.status === 429) c.header('Retry-After', '60');
      return c.json({ error: { code: error.code, message: error.message } }, error.status);
    }
    if (error instanceof ParseError) return c.json({ error: { code: 'unreadable_file', message: error.message } }, 400);
    console.error(error);
    return c.json({ error: { code: 'server_error', message: 'Something went wrong on our side. Nothing was saved.' } }, 500);
  });

  const body = async <T extends z.ZodType>(c: Context, schema: T) => {
    const input = await c.req.json().catch(() => { throw new ApiError(400, 'invalid_json', 'The request body is not valid JSON.'); });
    return shape.check(schema, input);
  };
  const param = (c: Context, name: string) => c.req.param(name)!;
  const me = (c: Context) => store.workspace(bearer(c.req.raw));

  app.get('/v1/health', c => {
    options.db.all('SELECT 1');
    return c.json({ status: 'ok', time: new Date().toISOString(), limits: { rows_per_file: LIMITS.rows, requests_per_minute: limit } });
  });
  app.get('/v1/openapi.json', c => c.json(openapi()));

  app.post('/v1/comparisons', async c => {
    const input = await body(c, shape.comparison);
    const before = seriesFrom(input.before, 'before.csv'), after = seriesFrom(input.after, 'after.csv');
    checkFigures(input.kind, before, after);
    const report = compareSeries(before, after, input.kind);
    // ?save=false answers without keeping anything.
    if (c.req.query('save') === 'false') return c.json({ id: null, report });
    await store.spend(who(c.req.raw), 'save');
    const { id, deleteToken, expiresAt } = await store.addComparison(before, after, input.kind);
    return c.json({ id, delete_token: deleteToken, expires_at: expiresAt, report: summary(report) }, 201);
  });
  app.get('/v1/comparisons/:id', c => {
    const x = store.comparison(param(c, 'id'));
    return c.json({ id: x.id, created_at: x.createdAt, expires_at: x.expiresAt, report: summary(compareSeries(x.before, x.after, x.kind)) });
  });
  app.get('/v1/comparisons/:id/series', c => {
    const x = store.comparison(param(c, 'id'));
    return c.json({ kind: x.kind, before: x.before, after: x.after });
  });
  app.get('/v1/comparisons/:id/changes', c => {
    const q = shape.check(z.object({ cause: z.string().optional(), date: shape.date.optional(), limit: shape.positive.max(1000).default(200), offset: z.coerce.number().int().min(0).default(0) }), c.req.query());
    const x = store.comparison(param(c, 'id'));
    const found = compareSeries(x.before, x.after, x.kind).changes.filter(r => (!q.cause || r.causes.includes(q.cause)) && (!q.date || r.date === q.date));
    return c.json({ total: found.length, changes: found.slice(q.offset, q.offset + q.limit) });
  });
  app.delete('/v1/comparisons/:id', async c => {
    await store.deleteComparison(param(c, 'id'), bearer(c.req.raw) ?? '');
    return c.body(null, 204);
  });

  app.post('/v1/workspaces', async c => { await store.spend(who(c.req.raw), 'workspace'); return c.json(await store.addWorkspace(), 201); });
  app.delete('/v1/workspace', async c => { store.deleteWorkspace(await me(c)); return c.body(null, 204); });

  app.get('/v1/datasets', async c => c.json({ datasets: store.datasets(await me(c)) }));
  app.post('/v1/datasets', async c => {
    const workspace = await me(c), input = await body(c, shape.dataset);
    return c.json(store.addDataset(workspace, input.name, input.kind), 201);
  });
  app.get('/v1/datasets/:id', async c => c.json(store.dataset(await me(c), param(c, 'id'))));
  app.delete('/v1/datasets/:id', async c => { store.deleteDataset(await me(c), param(c, 'id')); return c.body(null, 204); });
  app.post('/v1/datasets/:id/versions', async c => {
    const workspace = await me(c), input = await body(c, shape.version);
    const series = seriesFrom(input, 'version');
    checkFigures(store.dataset(workspace, param(c, 'id')).kind, series);
    await store.spend(who(c.req.raw), 'save');
    const result = await store.addVersion(workspace, param(c, 'id'), series, input.label, input.received_at);
    return c.json(result, result.saved ? 201 : 200);
  });
  app.get('/v1/datasets/:id/versions/:number', async c =>
    c.json(store.version(await me(c), param(c, 'id'), shape.check(shape.positive, param(c, 'number')))));
  app.get('/v1/datasets/:id/as-of/:date', async c =>
    c.json(store.asOf(await me(c), param(c, 'id'), shape.check(shape.date, param(c, 'date')))));
  app.get('/v1/datasets/:id/history/:date', async c =>
    c.json({ history: store.history(await me(c), param(c, 'id'), shape.check(shape.date, param(c, 'date'))) }));
  app.get('/v1/datasets/:id/compare', async c => {
    const q = shape.check(z.object({ from: shape.positive.optional(), to: shape.positive.optional() }), c.req.query());
    return c.json(store.compareVersions(await me(c), param(c, 'id'), q.from, q.to));
  });

  app.get('/v1/companies', c => c.json({
    source: 'US company filings, from the SEC',
    companies: Object.entries(COMPANIES).map(([ticker, { name }]) => ({ ticker, name })),
    measures: Object.entries(MEASURES).map(([id, { name, unit }]) => ({ id, name, unit })),
  }));
  const company = async (c: Context) => {
    const { period } = shape.check(z.object({ period: shape.period }), { period: c.req.query('period') });
    const facts = await filings.facts(param(c, 'ticker'), param(c, 'measure'));
    const about = { ticker: facts.ticker, company: facts.company, measure: { id: facts.measureId, name: facts.measure.name, unit: facts.measure.unit }, period, fetched_at: facts.fetchedAt, stale: facts.stale };
    return { period, facts, about };
  };
  app.get('/v1/companies/:ticker/:measure', async c => {
    const { period, facts, about } = await company(c);
    const at = shape.check(shape.moment.default('latest'), c.req.query('as_of'));
    const { sources } = figuresAt(facts, period, at);
    const filed = [...new Set(factsOf(facts, period).map(f => f.filed))].sort();
    return c.json({ ...about, as_of: at, figures: [...sources.values()], filing_dates: filed });
  });
  app.get('/v1/companies/:ticker/:measure/compare', async c => {
    const { period, facts, about } = await company(c);
    const from = shape.check(shape.moment.default('first'), c.req.query('from')), to = shape.check(shape.moment.default('latest'), c.req.query('to'));
    return c.json({ ...about, from, to, ...compareFilings(facts, period, from, to) });
  });
  app.get('/v1/companies/:ticker/:measure/history/:date', async c => {
    const { period, facts, about } = await company(c);
    return c.json({ ...about, history: periodHistory(facts, period, shape.check(shape.date, param(c, 'date'))) });
  });

  app.all('/mcp', async c => {
    // One request is counted as one call, so a request may not carry a list of them.
    if (c.req.method === 'POST' && /^\s*\[/.test(await c.req.raw.clone().text())) throw new ApiError(400, 'no_batches', 'Send one MCP message per request.');
    return mcp.fetch(c.req.raw);
  });
  return app;
}
