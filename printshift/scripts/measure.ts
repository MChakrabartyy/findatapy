/**
 * Plants known causes in generated price files and counts how many the engine finds.
 * Run: npm run measure
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { compareSeries } from '../src/engine/compare.ts';
import { parseCsv } from '../src/engine/parse.ts';
import type { Cause } from '../src/engine/types.ts';
import { scenario, type Truth } from '../tests/synthetic.ts';

// The engine was debugged on files 1 to 1000. These are files it had never seen.
const FILES = 1000, DAYS = 504, FIRST = 50_001;
type Kind = Truth['kind'];
const kinds: Record<Kind, { planted: number; found: number; strong: number }> = {
  dividend: { planted: 0, found: 0, strong: 0 }, split: { planted: 0, found: 0, strong: 0 },
  correction: { planted: 0, found: 0, strong: 0 }, decimal: { planted: 0, found: 0, strong: 0 },
};
const total = { files: FILES, planted: 0, found: 0, named: 0, wrong: 0, strong: 0, strongWrong: 0, perfectFiles: 0 };
const misses: string[] = [], wrong: string[] = [];

/** The kind, the day and the size must all be right. */
function matches(t: Truth, c: Cause, dates: string[]): boolean {
  if (t.kind !== c.kind || (t.kind === 'dividend' || t.kind === 'split' ? c.to : c.from) !== dates[t.at]) return false;
  if (t.kind === 'dividend') return Math.abs(c.amount! - t.size) < 0.005;
  if (t.kind === 'split') return c.ratio![0] === t.size && c.ratio![1] === 1;
  return Math.abs(c.factor! * t.size - 1) < 0.002;
}

for (let seed = FIRST; seed < FIRST + FILES; seed++) {
  const { before, after, truth } = scenario(seed, DAYS), report = compareSeries(before, after), dates = before.rows.map(r => r.date);
  const open = [...report.causes];
  let clean = true;
  for (const t of truth) {
    kinds[t.kind].planted++; total.planted++;
    const i = open.findIndex(c => matches(t, c, dates));
    if (i < 0) { clean = false; misses.push(`file ${seed}: ${t.kind} of ${t.size} on ${dates[t.at]}; saw ${report.causes.map(c => `${c.kind} ${c.to} ${c.amount?.toFixed(3) ?? c.factor?.toFixed(3) ?? ''}`).join(' | ')}`); continue; }
    kinds[t.kind].found++; total.found++;
    if (open[i]!.certainty === 'strong') kinds[t.kind].strong++;
    open.splice(i, 1);
  }
  total.named += report.causes.filter(c => c.certainty !== 'unknown').length;
  total.strong += report.causes.filter(c => c.certainty === 'strong').length;
  for (const c of open) {
    clean = false;
    if (c.certainty !== 'unknown') { total.wrong++; wrong.push(`file ${seed}: ${c.certainty} ${c.kind} ${c.from}..${c.to} ${c.amount ?? c.factor ?? ''}`); }
    if (c.certainty === 'strong') total.strongWrong++;
  }
  if (clean) total.perfectFiles++;
}

const long = scenario(7, 20_000), times = Array.from({ length: 9 }, () => { const t = performance.now(); compareSeries(long.before, long.after); return performance.now() - t; }).sort((a, b) => a - b);
const csv = readFileSync(new URL('../data/apple.csv', import.meta.url), 'utf8'), apple = compareSeries(parseCsv(csv, { valueColumn: 'close' }), parseCsv(csv, { valueColumn: 'adjusted' }));
const out = {
  run: new Date().toISOString().slice(0, 10), days: DAYS, total, kinds, medianMsFor20000Rows: Math.round(times[4]!),
  apple: { matched: apple.matched, changed: apple.changed, explained: apple.explained, dividends: apple.causes.filter(c => c.kind === 'dividend').length },
};
writeFileSync(new URL('../data/accuracy.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
if (process.argv.includes('--show')) console.log([...misses.slice(0, 15), '--', ...wrong.slice(0, 15)].join('\n'));
