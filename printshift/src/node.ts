import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { serve, type HttpBindings } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from './server/app.ts';
import { openSqlite } from './server/sqlite.ts';

const port = Number(process.env.PORT ?? 8787), path = process.env.DATABASE_PATH ?? './local/printshift.db';
// Set this only behind a proxy that overwrites the header. Otherwise visitors could choose their own address.
const trusted = process.env.VISITOR_HEADER;
mkdirSync(dirname(path), { recursive: true });

const addresses = new WeakMap<Request, string>();
const api = createApp({
  db: openSqlite(path), secContact: process.env.SEC_CONTACT,
  client: request => (trusted && request.headers.get(trusted)) || addresses.get(request) || 'unknown',
});
const app = new Hono<{ Bindings: HttpBindings }>();
const toApi = (request: Request, address = 'unknown') => { addresses.set(request, address); return api.fetch(request); };
app.all('/v1/*', c => toApi(c.req.raw, c.env.incoming.socket.remoteAddress));
app.all('/mcp', c => toApi(c.req.raw, c.env.incoming.socket.remoteAddress));
app.use('*', serveStatic({ root: './dist' }));
app.get('*', serveStatic({ path: './dist/index.html' }));
serve({ fetch: app.fetch, port }, () => console.log(`Printshift is on http://localhost:${port}`));
