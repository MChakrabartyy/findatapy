import { compareSeries } from '../engine/compare.ts';
import { placesOf } from '../engine/parse.ts';
import type { Report, Series } from '../engine/types.ts';
import { COMPANIES, MEASURES, type Measure } from './companies.ts';
import { ApiError, notFound } from './errors.ts';
import type { Store } from './store.ts';

export type Period = 'year' | 'quarter';
/** One figure as one filing stated it. */
export interface Fact { start: string | null; end: string; value: number; filing: string; form: string; filed: string }
export interface Filed { period: string; value: number; form: string; filed: string; url: string }
export interface Facts { ticker: string; company: string; cik: number; measureId: string; measure: Measure; facts: Fact[]; fetchedAt: string; stale: boolean }

const DAY = 86_400_000, FRESH = DAY;
const FORMS = new Set(['10-K', '10-K/A', '10-KT', '10-Q', '10-Q/A', '10-QT']);

export function readFacts(body: unknown, measure: Measure): Fact[] {
  const units = (body as { units?: Record<string, { start?: string; end: string; val: number; accn: string; form: string; filed: string }[]> }).units?.[measure.unit] ?? [];
  return units.filter(u => FORMS.has(u.form) && Number.isFinite(u.val))
    .map(u => ({ start: u.start ?? null, end: u.end, value: u.val, filing: u.accn, form: u.form, filed: u.filed }))
    .sort((a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed) || a.filing.localeCompare(b.filing));
}

const unavailable = () => new ApiError(502, 'source_unavailable', 'The SEC filing service did not answer. Try again in a minute.');

export class Filings {
  private store: Store; private request: typeof fetch; private agent: string;
  private pending = new Map<string, Promise<string>>();
  private failed = new Map<string, number>();
  constructor(store: Store, options: { fetch?: typeof fetch; contact?: string } = {}) {
    this.store = store;
    this.request = options.fetch ?? ((...a) => fetch(...a));
    this.agent = `printshift/1.0${options.contact ? ` (${options.contact})` : ''}`;
  }

  async facts(ticker: string, measureId: string): Promise<Facts> {
    ticker = ticker.toUpperCase();
    const company = Object.hasOwn(COMPANIES, ticker) ? COMPANIES[ticker] : undefined;
    const measure = Object.hasOwn(MEASURES, measureId) ? MEASURES[measureId] : undefined;
    if (!company) throw notFound(`A company with the ticker "${ticker.slice(0, 12)}"`);
    if (!measure) throw notFound(`A measure called "${measureId.slice(0, 40)}"`);
    const key = `${company.cik}/${measure.tag}`;
    let saved = this.store.cached(key), stale = false;
    if (!saved || Date.now() - saved.fetchedAt > FRESH) {
      try {
        // A source that just failed is left alone for a minute, however many people ask.
        if (Date.now() - (this.failed.get(key) ?? 0) < 60_000) throw unavailable();
        // Several readers can want the same page at once. One download serves them all.
        let job = this.pending.get(key);
        if (!job) this.pending.set(key, job = this.download(company.cik, measure).finally(() => this.pending.delete(key)));
        saved = { body: await job, fetchedAt: Date.now() };
      } catch (error) {
        if (!saved) throw error;
        stale = true;
      }
    }
    const facts = JSON.parse(saved.body) as Fact[];
    if (!facts.length) throw notFound(`${measure.name} for ${company.name}`);
    return { ticker, company: company.name, cik: company.cik, measureId, measure, facts, fetchedAt: new Date(saved.fetchedAt).toISOString(), stale };
  }
  private async download(cik: number, measure: Measure): Promise<string> {
    const url = `https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10, '0')}/us-gaap/${measure.tag}.json`;
    let facts: Fact[];
    try {
      const response = await this.request(url, { headers: { 'User-Agent': this.agent, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
      if (response.status === 404) facts = [];
      else if (!response.ok) throw new Error(`status ${response.status}`);
      else facts = readFacts(await response.json(), measure);
    } catch {
      this.failed.set(`${cik}/${measure.tag}`, Date.now());
      throw unavailable();
    }
    const body = JSON.stringify(facts);
    this.store.cache(`${cik}/${measure.tag}`, body);
    return body;
  }
}

const inPeriod = (measure: Measure, period: Period, ends: Set<string>) => (f: Fact) => {
  if (measure.instant) return period === 'quarter' || ends.has(f.end);
  const days = (Date.parse(f.end) - Date.parse(f.start!)) / DAY;
  return period === 'year' ? days >= 350 && days <= 380 : days >= 80 && days <= 100;
};
/** Balance sheet figures have no length, so a year end is a date that an annual report closed on. */
const yearEnds = (facts: Fact[]) => {
  const newest = new Map<string, string>();
  for (const f of facts) if (f.form.startsWith('10-K') && (newest.get(f.filing) ?? '') < f.end) newest.set(f.filing, f.end);
  return new Set(newest.values());
};
export const factsOf = (f: Facts, period: Period) => f.facts.filter(inPeriod(f.measure, period, yearEnds(f.facts)));

export const filingUrl = (cik: number, filing: string) => `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.replaceAll('-', '')}/${filing}-index.htm`;

/** Filings state large figures in thousands or millions, so trailing zeros are rounding, not precision. */
const precision = (value: number) => (Number.isInteger(value) && value !== 0 ? -Math.min(6, /0*$/.exec(String(value))![0].length) : placesOf(value));

type Pick = 'first' | 'latest' | string;
/** The figures as the filings stood: when first reported, at the latest, or on a date. */
export function figuresAt(f: Facts, period: Period, at: Pick): { series: Series; sources: Map<string, Filed> } {
  const chosen = new Map<string, Fact>();
  for (const fact of factsOf(f, period)) {
    if (at === 'first' ? chosen.has(fact.end) : at !== 'latest' && fact.filed > at) continue;
    chosen.set(fact.end, fact);
  }
  const facts = [...chosen.values()];
  const name = at === 'first' ? 'As first reported' : at === 'latest' ? 'Latest filings' : `Filed by ${at}`;
  return {
    series: { name, column: f.measure.name, rows: facts.map((x, i) => ({ date: x.end, value: x.value, line: i + 1, places: precision(x.value) })) },
    sources: new Map(facts.map(x => [x.end, { period: x.end, value: x.value, form: x.form, filed: x.filed, url: filingUrl(f.cik, x.filing) }])),
  };
}

export interface FilingComparison {
  report: Report; before: Series; after: Series; newPeriods: number;
  sources: Record<string, { before: Filed; after: Filed }>;
}
/** Compares only periods both sides cover. New quarters are news, not revisions. */
export function compareFilings(f: Facts, period: Period, from: Pick, to: Pick): FilingComparison {
  const b = figuresAt(f, period, from), a = figuresAt(f, period, to);
  const before = { ...b.series, rows: b.series.rows.filter(r => a.sources.has(r.date)) };
  const after = { ...a.series, rows: a.series.rows.filter(r => b.sources.has(r.date)) };
  if (!before.rows.length) throw new ApiError(404, 'not_found', `No ${period === 'year' ? 'yearly' : 'quarterly'} figures cover both of those dates.`);
  const sources = Object.fromEntries(before.rows.map(r => [r.date, { before: b.sources.get(r.date)!, after: a.sources.get(r.date)! }]));
  return { report: compareSeries(before, after, f.measure.unit === 'shares' ? 'shares' : 'figure'), before, after, newPeriods: a.series.rows.length - after.rows.length, sources };
}
/** Every different value the filings have given for one period, oldest first. */
export function periodHistory(f: Facts, period: Period, end: string): Filed[] {
  const out: Filed[] = [];
  for (const x of factsOf(f, period)) if (x.end === end && out.at(-1)?.value !== x.value)
    out.push({ period: x.end, value: x.value, form: x.form, filed: x.filed, url: filingUrl(f.cik, x.filing) });
  if (!out.length) throw notFound(`A ${period} ending ${end}`);
  return out;
}
