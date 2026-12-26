import { DurableObject } from 'cloudflare:workers';
import { createApp } from './server/app.ts';
import type { Db } from './server/db.ts';

interface Env { ASSETS: Fetcher; PRINTSHIFT: DurableObjectNamespace<Printshift>; SEC_CONTACT?: string }

/** Holds the database and answers the API. Its time limit is far above a plain Worker's. */
export class Printshift extends DurableObject<Env> {
  private app: ReturnType<typeof createApp>;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const { storage } = ctx;
    const db: Db = {
      all: <T,>(sql: string, ...params: (string | number | null)[]) => storage.sql.exec(sql, ...params).toArray() as T[],
      run: (sql, ...params) => { storage.sql.exec(sql, ...params); },
      transaction: work => storage.transactionSync(work),
    };
    this.app = createApp({ db, secContact: env.SEC_CONTACT, client: r => r.headers.get('cf-connecting-ip') ?? 'unknown' });
  }
  override fetch(request: Request): Response | Promise<Response> { return this.app.fetch(request); }
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/mcp' || pathname.startsWith('/v1/')) return env.PRINTSHIFT.getByName('main').fetch(request);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
