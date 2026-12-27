import { readFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Options } from '../src/server/app.ts';
import { ENDPOINTS } from '../src/server/endpoints.ts';
import { TOOLS } from '../web/src/pages/developers.tsx';
import { openSqlite } from '../src/server/sqlite.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const apple = read('../data/apple.csv'), filings = read('./fixtures/apple-diluted-eps.json');
const pair = { before: { csv: apple, value_column: 'close', name: 'Close' }, after: { csv: apple, value_column: 'adjusted', name: 'Adjusted' } };
const small = (value: number) => ({ csv: `date,price\n2024-01-02,10\n2024-01-03,${value}\n2024-01-04,12` });

let app: ReturnType<typeof createApp>, asked: { url: string; agent: string | null }[], sec: () => Response;
const start = (options: Partial<Options> = {}) => createApp({
  db: openSqlite(':memory:'), client: r => r.headers.get('x-test-client') ?? 'test', perMinute: 10_000,
  fetch: (async (url: string, init: RequestInit) => { asked.push({ url, agent: new Headers(init.headers).get('user-agent') }); return sec(); }) as typeof fetch, ...options,
});
beforeEach(() => { asked = []; sec = () => new Response(filings); app = start(); });

async function call(method: string, path: string, body?: unknown, key?: string) {
  const response = await app.request(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: key ? { Authorization: `Bearer ${key}` } : {} });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}
const workspace = async () => (await call('POST', '/v1/workspaces')).body.key as string;

describe('comparisons', () => {
  it('saves, reads, filters and deletes a report', async () => {
    const made = await call('POST', '/v1/comparisons', pair);
    expect(made.status).toBe(201);
    expect(made.body.report).toMatchObject({ changed: 500, explained: 500 });
    const at = `/v1/comparisons/${made.body.id}`;
    expect((await call('GET', at)).body.report.causes).toHaveLength(8);
    expect((await call('GET', `${at}/changes?limit=3`)).body).toMatchObject({ total: 500, changes: [{}, {}, {}] });
    expect((await call('GET', `${at}/changes?date=2015-02-17`)).body.changes[0].causes).toHaveLength(8);
    expect((await call('GET', `${at}/series`)).body.before.rows).toHaveLength(506);
    expect((await call('DELETE', at, undefined, 'wrong')).status).toBe(404);
    expect((await call('DELETE', at, undefined, made.body.delete_token)).status).toBe(204);
    expect((await call('GET', at)).status).toBe(404);
  });
  it('keeps nothing when asked not to', async () => {
    const r = await call('POST', '/v1/comparisons?save=false', pair);
    expect([r.status, r.body.id, r.body.report.changes.length]).toEqual([200, null, 500]);
  });
  it.each([
    [{}, /before/], [{ before: { csv: 'x' }, after: { csv: 'x' } }, /header row/], [{ ...pair, kind: 'weather' }, /kind/],
    [{ before: { csv: `date,v\n${Array.from({ length: 20_001 }, (_, i) => `${new Date(i * 86_400_000).toISOString().slice(0, 10)},1`).join('\n')}` }, after: small(1) }, /20,000/],
  ])('explains a bad request (%#)', async (body, message) => {
    const r = await call('POST', '/v1/comparisons', body);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(message);
  });
  it('rejects broken JSON and unknown addresses in the same shape', async () => {
    const broken = await app.request('/v1/comparisons', { method: 'POST', body: '{' });
    expect((await broken.json() as { error: { code: string } }).error.code).toBe('invalid_json');
    expect((await call('GET', '/v1/nothing')).body.error.code).toBe('not_found');
  });
  it('limits each visitor separately', async () => {
    app = start({ perMinute: 2 });
    const from = (who: string) => app.request('/v1/health', { headers: { 'x-test-client': who } });
    expect([(await from('a')).status, (await from('a')).status, (await from('a')).status, (await from('b')).status]).toEqual([200, 200, 429, 200]);
  });
});

describe('datasets', () => {
  it('keeps versions, answers as of a date and shows a value\'s history', async () => {
    const key = await workspace(), { body: d } = await call('POST', '/v1/datasets', { name: 'Prices' }, key);
    const add = (value: number, received_at: string) => call('POST', `/v1/datasets/${d.id}/versions`, { ...small(value), received_at }, key);
    expect((await add(11, '2024-02-01')).status).toBe(201);
    expect((await add(11, '2024-02-05')).body).toMatchObject({ saved: false, version: { number: 1 } });
    expect((await add(11.5, '2024-03-01')).body).toMatchObject({ saved: true, version: { number: 2 } });
    expect((await add(9, '2024-01-01')).body.error.code).toBe('out_of_order');
    const at = `/v1/datasets/${d.id}`;
    expect((await call('GET', `${at}/as-of/2024-02-20`, undefined, key)).body.version.number).toBe(1);
    expect((await call('GET', `${at}/as-of/2024-01-20`, undefined, key)).status).toBe(404);
    expect((await call('GET', `${at}/history/2024-01-03`, undefined, key)).body.history.map((h: { value: number }) => h.value)).toEqual([11, 11.5]);
    expect((await call('GET', `${at}/compare`, undefined, key)).body.report).toMatchObject({ changed: 1, causes: [{ kind: 'correction' }] });
  });
  it('keeps one workspace out of another', async () => {
    const mine = await workspace(), other = await workspace(), { body: d } = await call('POST', '/v1/datasets', { name: 'Mine' }, mine);
    await call('POST', `/v1/datasets/${d.id}/versions`, small(1), mine);
    for (const [method, path] of [['GET', ''], ['DELETE', ''], ['GET', '/versions/1'], ['GET', '/compare?from=1&to=1'], ['GET', '/history/2024-01-03'], ['GET', '/as-of/2030-01-01']])
      expect((await call(method!, `/v1/datasets/${d.id}${path}`, undefined, other)).status, path).toBe(404);
    expect((await call('POST', `/v1/datasets/${d.id}/versions`, small(2), other)).status).toBe(404);
    expect((await call('GET', '/v1/datasets', undefined, other)).body.datasets).toEqual([]);
    expect((await call('GET', '/v1/datasets')).status).toBe(401);
    expect((await call('GET', '/v1/datasets', undefined, 'ps_wrong')).status).toBe(401);
  });
  it('deletes everything with the workspace', async () => {
    const key = await workspace(), { body: d } = await call('POST', '/v1/datasets', { name: 'Mine' }, key);
    await call('POST', `/v1/datasets/${d.id}/versions`, small(1), key);
    expect((await call('DELETE', '/v1/workspace', undefined, key)).status).toBe(204);
    expect((await call('GET', '/v1/datasets', undefined, key)).status).toBe(401);
  });
});

describe('company filings', () => {
  const at = '/v1/companies/AAPL/diluted-eps';
  it('gives the figure as it stood, before later restatements and splits', async () => {
    const value = async (as_of: string) => (await call('GET', `${at}?as_of=${as_of}`)).body.figures.find((f: { period: string }) => f.period === '2008-09-27')?.value;
    expect([await value('2009-12-31'), await value('2010-02-01')]).toEqual([5.36, 6.78]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ url: expect.stringContaining('CIK0000320193'), agent: 'printshift/1.0' });
  });
  it('compares only periods both dates cover', async () => {
    const r = await call('GET', `${at}/compare?from=2020-01-31&to=2020-12-31`);
    expect(r.body.report.causes).toMatchObject([{ kind: 'split', ratio: [4, 1] }]);
    expect([r.body.report.added, r.body.report.removed, r.body.newPeriods]).toEqual([0, 0, 1]);
    expect(Object.keys(r.body.sources)).toHaveLength(r.body.report.matched);
  });
  it('shows a period\'s history with links to the filings', async () => {
    const { history } = (await call('GET', `${at}/history/2008-09-27`)).body;
    expect(history.map((h: { value: number }) => h.value)).toEqual([5.36, 6.78]);
    expect(history[1]).toMatchObject({ form: '10-K/A', filed: '2010-01-25', url: expect.stringMatching(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/320193\/\d{18}\//) });
  });
  it('answers plainly for unknown companies, measures and dates', async () => {
    expect((await call('GET', '/v1/companies/ZZZZ/diluted-eps')).status).toBe(404);
    expect((await call('GET', '/v1/companies/AAPL/constructor')).status).toBe(404);
    expect((await call('GET', `${at}?as_of=2020-02-31`)).status).toBe(400);
    expect((await call('GET', `${at}?as_of=1999-01-01`)).body.figures).toEqual([]);
    expect((await call('GET', `${at}/compare?from=1999-01-01`)).status).toBe(404);
  });
  it('reports an unreachable source, and serves the last copy when it has one', async () => {
    sec = () => new Response('', { status: 503 });
    expect(await call('GET', at)).toMatchObject({ status: 502, body: { error: { code: 'source_unavailable' } } });
    const db = openSqlite(':memory:');
    app = start({ db }); sec = () => new Response(filings);
    expect((await call('GET', at)).body.stale).toBe(false);
    db.run('UPDATE filings_cache SET fetched_at = 0'); sec = () => new Response('', { status: 503 });
    expect((await call('GET', at)).body.stale).toBe(true);
  });
});

it('describes exactly the endpoints that exist', async () => {
  const real = app.routes.filter(r => r.path.startsWith('/v1/')).map(r => `${r.method} ${r.path.replace(/:(\w+)/g, '{$1}')}`);
  expect(ENDPOINTS.map(([m, p]) => `${m.toUpperCase()} ${p}`).sort()).toEqual([...new Set(real)].sort());
  expect((await call('GET', '/v1/openapi.json')).body.paths['/v1/comparisons'].post.requestBody.content['application/json'].schema.required).toEqual(['before', 'after']);
});

describe('MCP server', () => {
  async function connect(key?: string) {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL('http://printshift.test/mcp'), {
      fetch: async (url, init) => app.request(String(url), init), requestInit: key ? { headers: { Authorization: `Bearer ${key}` } } : undefined,
    }));
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { failed: !!r.isError, data: JSON.parse((r.content as { text: string }[])[0]!.text) };
    };
    return { client, use };
  }
  it('lists its tools and compares files', async () => {
    const { client, use } = await connect();
    expect(TOOLS.map(t => t[0]).sort(), 'the website lists the same tools').toEqual((await client.listTools()).tools.map(t => t.name).sort());
    expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(['add_dataset_version', 'company_figures_as_of', 'company_period_history', 'compare_company_filings', 'compare_dataset_versions', 'compare_versions', 'get_report', 'list_companies', 'list_datasets']);
    const { data } = await use('compare_versions', pair);
    expect([data.causes.length, data.first_changes.length, data.changes_total]).toEqual([8, 25, 500]);
    expect((await use('company_period_history', { ticker: 'AAPL', measure: 'diluted-eps', period_end: '2008-09-27' })).data.history).toHaveLength(2);
    expect((await use('compare_company_filings', { ticker: 'AAPL', measure: 'diluted-eps' })).data.sources[0].before.url).toContain('sec.gov');
  });
  it('opens a shared report at one date', async () => {
    const { body } = await call('POST', '/v1/comparisons', pair), { use } = await connect();
    expect((await use('get_report', { report_id: body.id, date: '2015-02-17' })).data.changes_total).toBe(1);
  });
  it('needs the workspace key for saved data', async () => {
    const key = await workspace(), { body: d } = await call('POST', '/v1/datasets', { name: 'Mine' }, key);
    expect(await (await connect()).use('list_datasets')).toMatchObject({ failed: true, data: { error: expect.stringContaining('workspace key') } });
    const { use } = await connect(key);
    expect((await use('add_dataset_version', { dataset_id: d.id, ...small(1) })).data.saved).toBe(true);
    expect((await use('add_dataset_version', { dataset_id: d.id, ...small(1) })).data.saved).toBe(false);
    expect((await use('compare_dataset_versions', { dataset_id: d.id })).failed).toBe(true);
    expect((await use('list_datasets')).data.datasets[0].versions).toHaveLength(1);
  });
});

describe('abuse', () => {
  const from = (who: string, method: string, path: string, body?: unknown, key?: string) =>
    app.request(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'x-test-client': who, ...(key && { Authorization: `Bearer ${key}` }) } });
  it('stops one visitor saving without end, and leaves others alone', async () => {
    const tiny = { before: small(11), after: small(12) };
    for (let i = 0; i < 30; i++) expect((await from('a', 'POST', '/v1/comparisons', tiny)).status).toBe(201);
    const stopped = await from('a', 'POST', '/v1/comparisons', tiny);
    expect([stopped.status, (await stopped.json() as { error: { code: string } }).error.code]).toEqual([429, 'daily_limit']);
    expect((await from('a', 'POST', '/v1/comparisons?save=false', tiny)).status).toBe(200);
    expect((await from('b', 'POST', '/v1/comparisons', tiny)).status).toBe(201);
  });
  it('limits new workspaces, counting an IPv6 network as one visitor', async () => {
    const tries = [];
    for (let i = 1; i <= 6; i++) tries.push((await from(`2001:db8:1:2::${i}`, 'POST', '/v1/workspaces')).status);
    expect(tries).toEqual([201, 201, 201, 201, 201, 429]);
    expect((await from('2001:db8:1:3::1', 'POST', '/v1/workspaces')).status).toBe(201);
  });
  it('counts versions saved through the MCP server too', async () => {
    const db = openSqlite(':memory:'); app = start({ db });
    const key = await workspace(), { body: d } = await call('POST', '/v1/datasets', { name: 'Mine' }, key);
    const tool = async (value: number) => (await (await app.request('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_dataset_version', arguments: { dataset_id: d.id, ...small(value) } } }) })).text());
    expect(await tool(1)).toContain('saved');
    db.run("UPDATE usage SET used = 30 WHERE action = 'save'");
    expect(await tool(2)).toContain('limit of 30');
  });
  it('stops everyone once the day\'s total is spent or storage is full', async () => {
    const db = openSqlite(':memory:'), tiny = { before: small(11), after: small(12) };
    app = start({ db });
    await from('a', 'POST', '/v1/comparisons', tiny);
    db.run("UPDATE usage SET used = 600 WHERE action = 'save' AND who = 'all'");
    expect((await from('b', 'POST', '/v1/comparisons', tiny)).status).toBe(503);
    app = start({ db: { ...openSqlite(':memory:'), size: () => 2e9 } });
    expect((await from('b', 'POST', '/v1/comparisons', tiny)).status).toBe(503);
  });
  it('stops all server work past the daily total', async () => {
    const db = openSqlite(':memory:'); app = start({ db });
    await from('a', 'GET', '/v1/companies');
    db.run("UPDATE usage SET used = 10000 WHERE action = 'work' AND who = 'all'");
    expect((await from('b', 'GET', '/v1/companies')).status).toBe(503);
    expect((await from('b', 'GET', '/v1/health')).status).toBe(200);
  });
  it('gives other websites no access through a visitor\'s browser', async () => {
    const r = await app.request('/v1/companies', { headers: { Origin: 'https://elsewhere.example' } });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
  it('leaves a failing source alone for a minute', async () => {
    sec = () => new Response('', { status: 503 });
    for (let i = 0; i < 5; i++) await call('GET', '/v1/companies/AAPL/diluted-eps');
    expect(asked).toHaveLength(1);
  });
  it('refuses many tool calls packed into one request', async () => {
    const r = await app.request('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]) });
    expect([r.status, (await r.json() as { error: { code: string } }).error.code]).toEqual([400, 'no_batches']);
  });
  it('answers hostile files quickly and briefly', async () => {
    const day = (i: number) => new Date(i * 86_400_000).toISOString().slice(0, 10);
    const file = (f: (i: number) => string) => ({ csv: `date,close\n${Array.from({ length: 20_000 }, (_, i) => `${day(i)},${f(i)}`).join('\n')}` });
    const flat = file(() => '100'), steps = file(i => (100 + ((Math.floor(i / 4) * 7919) % 97) / 40).toFixed(4));
    const began = performance.now();
    const r = await app.request('/v1/comparisons?save=false', { method: 'POST', body: JSON.stringify({ before: flat, after: steps }) });
    expect((await r.text()).length).toBeLessThan(6_000_000);
    expect((await call('POST', '/v1/comparisons?save=false', { before: flat, after: steps, kind: 'figure' })).status).toBe(400);
    expect((await call('POST', '/v1/comparisons?save=false', { before: { csv: `date,close\n2020-01-01,${'1'.repeat(500_000)}x` }, after: small(1) })).status).toBe(400);
    expect((await call('POST', '/v1/comparisons?save=false', { before: { csv: `date${',a'.repeat(5000)}\n2020-01-01` }, after: small(1) })).status).toBe(400);
    expect(performance.now() - began).toBeLessThan(3000);
  });
});
