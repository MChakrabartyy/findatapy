import type { Effect, Series, SeriesKind } from './types.ts';

const YEAR = 252;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const deviation = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)); };

function priceStats(values: number[]) {
  const returns = values.slice(1).map((v, i) => v / values[i]! - 1);
  // The study's 1-day reversal: hold the opposite of yesterday's move.
  const reversal = [0, ...returns.slice(1).map((r, i) => -Math.sign(returns[i]!) * r)];
  const sd = deviation([0, ...reversal]);
  return {
    gain: values.at(-1)! / values[0]! - 1,
    volatility: deviation(returns) * Math.sqrt(YEAR),
    reversal: sd ? (mean([0, ...reversal]) / sd) * Math.sqrt(YEAR) : null,
  };
}

/** What a reader would measure on each version, over the dates both share. */
export function effectsOf(before: Series, after: Series, kind: SeriesKind): Effect[] {
  const b = new Map(before.rows.map(r => [r.date, r.value]));
  const shared = after.rows.filter(r => r.value !== null && b.get(r.date) != null);
  const old = shared.map(r => b.get(r.date)!), now = shared.map(r => r.value!);
  if (shared.length < 2) return [];
  if (kind === 'figure') {
    const latest = (v: number[]) => (v.at(-2)! > 0 ? v.at(-1)! / v.at(-2)! - 1 : null);
    return [
      { label: 'Average', before: mean(old), after: mean(now), format: 'number' },
      { label: 'Latest value', before: old.at(-1)!, after: now.at(-1)!, format: 'number' },
      { label: 'Latest growth', before: latest(old), after: latest(now), format: 'percent' },
    ];
  }
  if (shared.length < 20 || [...old, ...now].some(v => v <= 0)) return [];
  const x = priceStats(old), y = priceStats(now);
  return [
    { label: 'Gain over the period', before: x.gain, after: y.gain, format: 'percent' },
    { label: 'Yearly volatility', before: x.volatility, after: y.volatility, format: 'percent' },
    { label: 'Sharpe of a 1-day reversal', before: x.reversal, after: y.reversal, format: 'number' },
  ];
}
