/**
 * Reads every company and measure from the SEC and counts how often a yearly figure changed after it was first reported.
 * Run: node --experimental-strip-types scripts/filings-study.ts
 */
import { writeFileSync } from 'node:fs';
import { COMPANIES, MEASURES } from '../src/server/companies.ts';
import { ApiError } from '../src/server/errors.ts';
import { Filings, compareFilings, factsOf } from '../src/server/filings.ts';
import { openSqlite } from '../src/server/sqlite.ts';
import { Store } from '../src/server/store.ts';

const filings = new Filings(new Store(openSqlite(':memory:')));
const available: Record<string, string[]> = {}, measures: Record<string, { companies: number; figures: number; changed: number; split: number; units: number }> = {};
const companies: Record<string, { figures: number; changed: number }> = {};
const largest: { ticker: string; measure: string; period: string; first: number; latest: number }[] = [];
let verizon: unknown;
const total = { companies: 0, figures: 0, changed: 0, split: 0, units: 0, companiesChanged: 0 };

for (const ticker of Object.keys(COMPANIES)) {
  available[ticker] = [];
  const own = companies[ticker] = { figures: 0, changed: 0 };
  let any = false;
  // The SEC allows ten requests a second. Four at a time, one company after another, stays below that.
  const ids = Object.keys(MEASURES);
  for (let i = 0; i < ids.length; i += 4) {
    const wait = new Promise(done => setTimeout(done, 500));
    await Promise.all(ids.slice(i, i + 4).map(async id => {
      const facts = await filings.facts(ticker, id).catch(e => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
      if (!facts) return;
      // Only periods that more than one filing covered had a chance to change.
      const filed = new Map<string, Set<string>>();
      for (const f of factsOf(facts, 'year')) filed.set(f.end, (filed.get(f.end) ?? new Set()).add(f.filing));
      if (filed.size < 3) return;
      available[ticker]!.push(id);
      const { report } = compareFilings(facts, 'year', 'first', 'latest');
      const repeated = report.matched - [...filed.values()].filter(s => s.size < 2).length;
      const splits = new Set(report.causes.filter(c => c.kind === 'split').map(c => c.id));
      const split = report.changes.filter(c => c.causes.some(x => splits.has(x))).length;
      const units = report.causes.filter(c => c.kind === 'decimal').length;
      const m = (measures[id] ??= { companies: 0, figures: 0, changed: 0, split: 0, units: 0 });
      for (const t of [m, total]) { t.figures += repeated; t.changed += report.changed; t.split += split; t.units += units; }
      own.figures += repeated; own.changed += report.changed;
      if (ticker === 'VZ' && id === 'net-income') verizon = { ...compareFilings(facts, 'year', 'first', 'latest'), company: facts.company, measure: facts.measure };
      m.companies++; any ||= report.changed > 0;
      for (const c of report.changes) if (c.before?.value && c.after?.value && c.causes.every(x => report.causes.find(k => k.id === x)!.kind === 'restated'))
        largest.push({ ticker, measure: id, period: c.date, first: c.before.value, latest: c.after.value });
    }));
    await wait;
  }
  available[ticker]!.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
  total.companies++; if (any) total.companiesChanged++;
}
largest.sort((a, b) => Math.abs(Math.log(Math.abs(b.latest / b.first))) - Math.abs(Math.log(Math.abs(a.latest / a.first))));
const out = { source: 'SEC EDGAR company facts', run: new Date().toISOString().slice(0, 10), question: 'Yearly figures stated in at least two filings: first reported against latest', total, measures, companies, available, largest: largest.slice(0, 25) };
writeFileSync(new URL('../data/filings-study.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
writeFileSync(new URL('../data/verizon.json', import.meta.url), JSON.stringify(verizon) + '\n');
console.log(JSON.stringify({ total, measures, largest: largest.slice(0, 14) }, null, 1));
console.log(Object.entries(available).map(([t, m]) => `${t}:${m.length}`).join(' '));
