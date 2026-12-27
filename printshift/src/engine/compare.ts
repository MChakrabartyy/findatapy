import { effectsOf } from './effects.ts';
import type { Cause, CauseKind, Certainty, Change, Report, Row, Series, SeriesKind } from './types.ts';

interface Pair { i: number; date: string; b: Row; a: Row; factor: number; slack: number }
/** Consecutive rows whose after/before ratio is the same once rounding is allowed for. */
interface Run { rows: Pair[]; factor: number; slack: number }

const SPLITS: [number, number][] = [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [10, 1], [15, 1], [20, 1], [25, 1], [30, 1], [50, 1], [100, 1], [3, 2], [4, 3], [5, 4], [5, 2]];

/** Sixty years of quarterly dividends. */
const MAX_LEVELS = 240;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const n = (x: number) => x.toLocaleString('en-US');
const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const pct = (x: number) => `${Math.abs(x * 100).toFixed(Math.abs(x) < 0.001 ? 3 : 2)}%`;
export const formatValue = (v: number | null) => v === null ? 'blank' : v.toLocaleString('en-US', { maximumFractionDigits: 6 });
const median = (xs: number[]) => { const s = [...xs].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** The largest error rounding alone can put into after/before, as a share of the ratio. */
const slackOf = (b: Row, a: Row) =>
  1e-9 + 0.5 * 10 ** -b.places / Math.abs(b.value!) + 0.5 * 10 ** -a.places / Math.abs(a.value!);

const agrees = (p: Pair, factor: number, slack: number) => Math.abs(p.factor / factor - 1) <= p.slack + slack;

function makeRun(rows: Pair[]): Run {
  if (rows.every(p => p.a.value === p.b.value)) return { rows, factor: 1, slack: 0 };
  // The true factor sits inside every row's rounding range, so their overlap pins it down.
  let lo = -Infinity, hi = Infinity;
  for (const p of rows) { lo = Math.max(lo, p.factor * (1 - p.slack)); hi = Math.min(hi, p.factor * (1 + p.slack)); }
  if (lo > hi) [lo, hi] = [hi, lo];
  const factor = (lo + hi) / 2;
  return { rows, factor, slack: Math.max((hi - lo) / 2 / factor, 1e-9) };
}

function runsOf(pairs: Pair[]): Run[] {
  const runs: Run[] = [];
  let open: Pair[] = [], lo = -Infinity, hi = Infinity;
  for (const p of pairs) {
    // Every row allows a range of true factors; a run lasts while the ranges overlap.
    const l = p.factor * (1 - p.slack), h = p.factor * (1 + p.slack);
    if (open.length && Math.max(lo, l) <= Math.min(hi, h) && (p.a.value === p.b.value) === (open[0]!.a.value === open[0]!.b.value)) {
      open.push(p); lo = Math.max(lo, l); hi = Math.min(hi, h);
    } else {
      if (open.length) runs.push(makeRun(open));
      open = [p]; lo = l; hi = h;
    }
  }
  if (open.length) runs.push(makeRun(open));
  return runs;
}

function splitOf(ratio: number, slack: number): [number, number] | null {
  let best: [number, number] | null = null, gap = Math.max(0.0015, Math.min(slack, 0.02));
  for (const [p, q] of SPLITS) for (const r of [[p, q], [q, p]] as [number, number][]) {
    const off = Math.abs(ratio * r[0] / r[1] - 1);
    if (off <= gap) { best = r; gap = off; }
  }
  return best;
}
const splitName = ([p, q]: [number, number]) => (p > q ? `${p}-for-${q} split` : `${p}-for-${q} reverse split`);

/** Compare two versions of one series and group the differences into causes. */
export function compareSeries(before: Series, after: Series, kind: SeriesKind = 'price'): Report {
  const inAfter = new Map(after.rows.map(r => [r.date, r]));
  const inBefore = new Set(before.rows.map(r => r.date));
  const changes = new Map<string, Change>();
  const pairs: Pair[] = [];
  const causes: Cause[] = [];
  const supported = new Set<string>();
  let matched = 0;

  const cause = (kindOf: CauseKind, certainty: Certainty, title: string, detail: string, dates: string[], extra: Partial<Cause> = {}) => {
    const id = `c${causes.length + 1}`;
    causes.push({ id, kind: kindOf, certainty, title, detail, from: dates[0]!, to: dates.at(-1)!, rows: dates.length, ...extra });
    for (const d of dates) changes.get(d)?.causes.push(id);
    if (certainty !== 'unknown') supported.add(id);
  };

  const gone: string[] = [], filled: string[] = [], blanked: string[] = [], signs: Pair[] = [], zeros: string[] = [];
  for (const b of before.rows) {
    const a = inAfter.get(b.date);
    if (!a) { gone.push(b.date); changes.set(b.date, { date: b.date, before: b, after: null, causes: [] }); continue; }
    matched++;
    if (a.value !== b.value) changes.set(b.date, { date: b.date, before: b, after: a, causes: [] });
    if (a.value === null && b.value === null) continue;
    if (b.value === null) { filled.push(b.date); continue; }
    if (a.value === null) { blanked.push(b.date); continue; }
    if (a.value === 0 || b.value === 0) { if (a.value !== b.value) zeros.push(b.date); continue; }
    const p: Pair = { i: pairs.length, date: b.date, b, a, factor: a.value / b.value, slack: slackOf(b, a) };
    if (p.factor < 0) signs.push(p); else pairs.push(p);
  }
  const added = after.rows.filter(r => !inBefore.has(r.date));
  for (const r of added) changes.set(r.date, { date: r.date, before: null, after: r, causes: [] });

  if (kind !== 'price') explainFigures(pairs, kind, cause); else explainFactors(pairs, kind, cause);

  for (const p of signs) {
    const flipped = Math.abs(p.factor + 1) <= p.slack;
    cause(flipped ? 'sign' : 'restated', flipped ? 'strong' : 'unknown',
      flipped ? 'Sign flipped' : 'Restated across zero', `${formatValue(p.b.value)} became ${formatValue(p.a.value)} on ${day(p.date)}.`, [p.date]);
  }
  if (zeros.length) cause('restated', 'unknown', 'Changed to or from zero', `${plural(zeros.length, 'value')} moved to or from zero, so no ratio can be taken.`, zeros);
  if (filled.length) cause('filled', 'strong', 'Blanks filled in', `${plural(filled.length, 'blank value')} now ${filled.length === 1 ? 'has a number' : 'have numbers'}.`, filled);
  if (blanked.length) cause('blanked', 'strong', 'Values removed', `${plural(blanked.length, 'value')} ${blanked.length === 1 ? 'is' : 'are'} now blank.`, blanked);
  if (added.length) cause('added', 'strong', 'Dates added', `${plural(added.length, 'date')} ${added.length === 1 ? 'appears' : 'appear'} only in the newer version.`, added.map(r => r.date));
  if (gone.length) cause('removed', 'strong', 'Dates removed', `${plural(gone.length, 'date')} ${gone.length === 1 ? 'is' : 'are'} missing from the newer version.`, gone);

  const all = [...changes.values()].sort((x, y) => (x.date < y.date ? -1 : 1));
  // A row counts as explained only when every step behind it has a supported cause.
  const explained = all.filter(c => c.causes.length > 0 && c.causes.every(id => supported.has(id))).length;
  causes.sort((x, y) => (x.to < y.to ? 1 : x.to > y.to ? -1 : 0));
  const report: Report = {
    kind,
    before: { name: before.name, column: before.column, rows: before.rows.length },
    after: { name: after.name, column: after.column, rows: after.rows.length },
    matched, changed: all.length - added.length - gone.length, added: added.length, removed: gone.length,
    explained, headline: '', causes, changes: all, effects: effectsOf(before, after, kind),
  };
  report.headline = headlineOf(report);
  return report;
}

type AddCause = (kind: CauseKind, certainty: Certainty, title: string, detail: string, dates: string[], extra?: Partial<Cause>) => void;

function explainFactors(pairs: Pair[], kind: SeriesKind, cause: AddCause) {
  if (!pairs.some(p => p.a.value !== p.b.value)) return;
  const changedDates = (rows: Pair[]) => rows.filter(p => p.a.value !== p.b.value).map(p => p.date);
  const runs = runsOf(pairs);
  const need = pairs.length < 12 ? 2 : 4;

  // Long runs are the levels. Whatever is left over is an individual change.
  let levels: Run[] = [];
  // Every level is listed on every row before it, so a file that steps every few rows would grow without end.
  const steps = runs.filter(r => r.rows.length >= need).length;
  if (steps > MAX_LEVELS) {
    const dates = changedDates(pairs);
    cause('restated', 'unknown', 'Values restated in many steps', `${plural(dates.length, 'value')} moved in ${n(steps)} separate steps. That is too many to name one by one.`, dates);
    return;
  }
  const loose: Pair[] = [];
  runs.forEach((run, i) => {
    const last = i === runs.length - 1;
    const tail = last && run.factor === 1 && levels.length > 0 && levels.at(-1)!.factor !== 1;
    if (run.rows.length >= need || tail) {
      const prev = levels.at(-1);
      if (prev && Math.abs(prev.factor / run.factor - 1) <= prev.slack + run.slack && (prev.factor === 1) === (run.factor === 1)) {
        levels[levels.length - 1] = makeRun([...prev.rows, ...run.rows]);
      } else levels.push(run);
    } else loose.push(...run.rows);
  });
  // Rounding can strand rows that fit the level beside them.
  const stray: Pair[] = [];
  for (const p of loose) {
    // A row inside a level can only belong to that level, even when an older one has the same factor.
    const inside = levels.find(l => l.rows[0]!.i < p.i && l.rows.at(-1)!.i > p.i);
    const next = levels.find(l => l.rows[0]!.i > p.i), prev = levels.findLast(l => l.rows.at(-1)!.i < p.i);
    const home = (inside ? [inside] : [prev, next]).find(l => l && agrees(p, l.factor, l.slack) && (l.factor !== 1 || p.a.value === p.b.value));
    if (home) { home.rows.push(p); home.rows.sort((x, y) => x.i - y.i); } else stray.push(p);
  }

  explainLevels(levels, kind, cause, changedDates);
  explainStrays(stray.filter(p => p.a.value !== p.b.value), levels, pairs.length, cause);
}

/** Two splits a filing can apply at once, such as 7-for-1 followed by 4-for-1. */
const FIGURE_SPLITS = (() => {
  const single = SPLITS.filter(([p]) => p <= 50), all = new Map(single.map(r => [r[0] / r[1], r]));
  for (const [a, b] of single) for (const [c, d] of single) if (b === 1 && d === 1 && a * c <= 60 && !all.has(a * c)) all.set(a * c, [a * c, 1]);
  return [...all.values()].flatMap(([p, q]): [number, number][] => [[p, q], [q, p]]);
})();

/**
 * Reported figures do not move in levels. Each filing restates only the few periods it shows,
 * so rows are grouped by the ratio they share, wherever they sit.
 */
function explainFigures(pairs: Pair[], kind: SeriesKind, cause: AddCause) {
  let left = pairs.filter(p => p.a.value !== p.b.value);
  const fits = (p: Pair, [x, y]: [number, number]) => Math.abs(p.factor * x / y - 1) <= p.slack;
  for (;;) {
    let best: { ratio: [number, number]; rows: Pair[]; gap: number } | null = null;
    for (const ratio of FIGURE_SPLITS) {
      const rows = left.filter(p => fits(p, ratio));
      // A tiny figure fits many ratios once rounded, so it cannot name a split alone.
      if (!rows.some(p => p.slack < 0.02)) continue;
      const gap = median(rows.map(p => Math.abs(p.factor * ratio[0] / ratio[1] - 1)));
      if (!best || rows.length > best.rows.length || (rows.length === best.rows.length && gap < best.gap)) best = { ratio, rows, gap };
    }
    if (!best) break;
    const { ratio, rows } = best;
    const [p, q] = ratio, count = plural(rows.length, 'figure'), split = kind === 'shares' ? ([q, p] as [number, number]) : ratio;
    cause('split', rows.filter(r => r.slack < 0.02).length > 1 ? 'strong' : 'possible', splitName(split),
      `${count} ${rows.length === 1 ? 'was' : 'were'} multiplied by ${p === 1 ? q : `${q}/${p}`}, which fits a ${splitName(split)}.`, rows.map(r => r.date), { ratio: split, factor: q / p });
    left = left.filter(r => !rows.includes(r));
  }
  const slipped = left.filter(p => { const t = Math.log10(p.factor), k = Math.round(t); return Math.abs(k) >= 2 && Math.abs(p.factor / 10 ** k - 1) <= p.slack; });
  for (const p of slipped) cause('decimal', 'strong', 'Decimal point moved', `${formatValue(p.b.value)} became ${formatValue(p.a.value)} for the period ending ${day(p.date)}.`, [p.date], { factor: p.factor });
  left = left.filter(p => !slipped.includes(p));
  if (!left.length) return;
  const { factor } = makeRun(left);
  if (left.length > 2 && left.every(p => agrees(p, factor, 0))) {
    cause('rescale', 'unknown', 'Shared shift', `${plural(left.length, 'figure')} were multiplied by ${factor.toFixed(4)}. No common split fits.`, left.map(p => p.date), { factor });
    return;
  }
  const typical = pct(median(left.map(p => Math.abs(p.factor - 1))));
  cause('restated', 'unknown', left.length === 1 ? 'Figure restated' : 'Figures restated',
    left.length === 1 ? `${formatValue(left[0]!.b.value)} became ${formatValue(left[0]!.a.value)}, a change of ${typical}. The numbers alone do not say why.`
      : `${plural(left.length, 'figure')} changed by different amounts, typically ${typical}. The numbers alone do not say why.`, left.map(p => p.date));
}

function explainLevels(levels: Run[], kind: SeriesKind, cause: AddCause, changedDates: (rows: Pair[]) => string[]) {
  if (!levels.length) return;
  // Measure every level against the part that did not change, or the newest part if all of it did.
  let anchor = levels.findLastIndex(l => l.factor === 1);
  if (anchor < 0) {
    anchor = levels.length - 1;
    const { factor, slack } = levels[anchor]!;
    const dates = changedDates(levels.flatMap(l => l.rows));
    const ratio = splitOf(factor, slack);
    if (ratio) {
      cause('split', 'strong', splitName(ratio), `Every value was multiplied by ${ratio[1]}/${ratio[0]}, which fits a ${splitName(ratio)} after the last date shown.`, dates, { ratio, factor });
    } else {
      cause('scale', 'possible', 'One factor for the whole file', `All values share an extra factor of ${factor.toFixed(6)}. Adjusted files look like this when a dividend or split falls after their last date.`, dates, { factor });
    }
  }
  for (let i = 1; i < levels.length; i++) {
    const older = levels[i - 1]!, newer = levels[i]!;
    const boundary = newer.rows[0]!, last = older.rows.at(-1)!;
    // Rows on the far side of the anchor are the ones this step moved.
    const forward = i > anchor;
    const moved = changedDates((forward ? levels.slice(i) : levels.slice(0, i)).flatMap(l => l.rows));
    const step = older.factor / newer.factor, slack = older.slack + newer.slack;
    const where = forward ? `from ${day(boundary.date)} on` : `before ${day(boundary.date)}`;
    const ratio = Math.abs(step - 1) > 0.15 ? splitOf(step, slack) : null;
    const extra = { from: forward ? boundary.date : older.rows[0]!.date, to: forward ? newer.rows.at(-1)!.date : boundary.date, factor: forward ? 1 / step : step };
    if (ratio) {
      const applied = forward ? ([ratio[1], ratio[0]] as [number, number]) : ratio;
      cause('split', 'strong', splitName(applied), `Values ${where} were multiplied by ${applied[1]}/${applied[0]}, which fits a ${splitName(applied)}.`, moved, { ...extra, ratio: applied });
      continue;
    }
    // Adjusting removes the dividend's share of the prior close: factor = 1 - cash / close.
    const undo = step > 1, share = undo ? 1 - 1 / step : 1 - step;
    if (kind === 'price' && !forward && share < 0.2) {
      const close = undo ? last.a : last.b, cash = share * close.value!, error = slack * close.value!;
      const cents = Math.abs(cash * 100 - Math.round(cash * 100)) / 100;
      const exact = error < 0.0025 && cents <= error + 0.0005 && cash > 0.005;
      const money = cash.toFixed(exact ? 2 : cash < 0.1 ? 4 : 3);
      cause('dividend', exact ? 'strong' : 'possible', `Dividend of $${money}${undo ? ' put back' : ''}`,
        `Values ${where} were ${undo ? 'raised' : 'lowered'} by ${pct(share)}. That fits a ${exact ? '' : 'cash dividend of about '}$${money}${exact ? ' cash dividend' : ''} against a close of $${close.value! >= 1 ? close.value!.toFixed(2) : formatValue(close.value)} on ${day(last.date)}.`,
        moved, { ...extra, amount: cash });
      continue;
    }
    cause('rescale', 'unknown', 'Level shift', `Values ${where} were multiplied by ${(forward ? 1 / step : step).toFixed(4)}. No dividend or common split fits.`, moved, extra);
  }
}

function explainStrays(stray: Pair[], levels: Run[], total: number, cause: AddCause) {
  if (!stray.length) return;
  const left: { p: Pair; off: number }[] = [];
  for (const p of stray) {
    const around = [levels.findLast(l => l.rows[0]!.i < p.i), levels.find(l => l.rows.at(-1)!.i > p.i)].filter((l): l is Run => !!l);
    // Judge the row against whichever neighbouring level it is closest to.
    const base = around.length ? around.reduce((x, y) => (Math.abs(Math.log(p.factor / y.factor)) < Math.abs(Math.log(p.factor / x.factor)) ? y : x)).factor : 1;
    const off = p.factor / base, ten = Math.log10(off), power = Math.round(ten);
    if (power !== 0 && Math.abs(ten - power) < 0.005) {
      cause('decimal', 'strong', 'Decimal point moved', `${formatValue(p.b.value)} became ${formatValue(p.a.value)} on ${day(p.date)}, a factor of ${power > 0 ? n(10 ** power) : `1/${n(10 ** -power)}`}.`, [p.date], { factor: off });
    } else left.push({ p, off });
  }
  if (!left.length) return;
  const size = left.length;
  // A few changed days among many that agree are corrections. Otherwise the series itself moved.
  if (size <= Math.max(3, total * 0.05) && size * 2 < total) {
    for (const { p, off } of left)
      cause('correction', 'possible', 'Single value corrected', `${formatValue(p.b.value)} became ${formatValue(p.a.value)} on ${day(p.date)}, ${off > 1 ? 'up' : 'down'} ${pct(off - 1)} against the days around it.`, [p.date], { factor: off });
  } else {
    const typical = median(left.map(l => Math.abs(l.off - 1)));
    cause('restated', 'unknown', 'Values restated one by one', `${plural(size, 'value')} changed by different amounts, typically ${pct(typical)}. No single event explains them.`, left.map(l => l.p.date));
  }
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export function headlineOf(r: Report): string {
  if (!r.matched) return 'These versions share no dates.';
  const total = r.changes.length;
  if (!total) return `All ${n(r.matched)} values match.`;
  const main = r.changed ? `${plural(r.changed, 'value')} ${r.changed === 1 ? 'differs' : 'differ'}.`
    : `The ${plural(r.matched, 'shared value')} ${r.matched === 1 ? 'matches' : 'match'}.`;
  const known = r.causes.filter(c => c.certainty !== 'unknown' && c.kind !== 'added' && c.kind !== 'removed');
  if (!r.changed) {
    const parts = [r.added && `${plural(r.added, 'date')} added`, r.removed && `${plural(r.removed, 'date')} removed`].filter(Boolean);
    return `${main} ${parts.join(', ')}.`;
  }
  if (!known.length) return `${main} No single cause fits.`;
  const kinds = new Set(known.map(c => c.kind));
  const names: Record<CauseKind, [string, string]> = {
    dividend: ['dividend', 'dividends'], split: ['split', 'splits'], scale: ['shared factor', 'shared factors'], rescale: ['shift', 'shifts'],
    correction: ['correction', 'corrections'], decimal: ['decimal slip', 'decimal slips'], sign: ['sign flip', 'sign flips'], restated: ['restatement', 'restatements'],
    filled: ['filled gap', 'filled gaps'], blanked: ['removed value', 'removed values'], added: ['added date', 'added dates'], removed: ['removed date', 'removed dates'],
  };
  const count = (c: number) => WORDS[c] ?? n(c);
  const what = kinds.size === 1 ? names[known[0]!.kind][known.length === 1 ? 0 : 1] : 'causes';
  const verb = known.length === 1 ? 'explains' : 'explain';
  const pronoun = r.changed === 1 ? 'it' : 'them';
  const short = r.explained < total;
  return `${main} ${count(known.length)} ${what} ${verb} ${short ? `${n(r.explained)} of ${pronoun}` : pronoun}.`;
}
