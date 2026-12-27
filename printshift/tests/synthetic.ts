import type { Row, Series } from '../src/engine/types.ts';

/** Small seeded generator, so every run of the tests and measurements is the same. */
export function random(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const series = (name: string, values: (number | null)[], places = 2, dates = businessDays(values.length)): Series =>
  ({ name, column: 'close', rows: values.map((v, i): Row => ({ date: dates[i]!, value: v === null ? null : Number(v.toFixed(places)), line: i + 2, places })) });

export function businessDays(count: number, start = '2020-01-02'): string[] {
  const out: string[] = [], d = new Date(`${start}T00:00:00Z`);
  while (out.length < count) { if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
export function walk(next: () => number, days: number, start = 80 + next() * 120): number[] {
  const out = [start];
  while (out.length < days) out.push(out.at(-1)! * Math.exp(0.015 * Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next())));
  return out.map(v => Number(v.toFixed(2)));
}

export interface Truth { kind: 'dividend' | 'split' | 'correction' | 'decimal'; at: number; size: number }

/** A raw price history and a later version of it whose changes are all known. */
export function scenario(seed: number, days = 504) {
  const next = random(seed), raw = walk(next, days), truth: Truth[] = [];
  const events = Array.from({ length: Math.floor(next() * 9) }, (_, k) => 20 + Math.floor(((k + next() * 0.8) * (days - 40)) / 9));
  const factors = raw.map(() => 1), old = [...raw];
  const splitAt = next() < 0.3 && events.length ? events[Math.floor(next() * events.length)] : -1;
  for (const at of events) {
    if (at === splitAt) {
      const by = [2, 3, 4, 10][Math.floor(next() * 4)]!;
      for (let i = 0; i < at; i++) factors[i]! /= by;
      truth.push({ kind: 'split', at, size: by });
    } else {
      const cash = Number((0.2 + next() * 1.3).toFixed(2)), f = 1 - cash / raw[at - 1]!;
      for (let i = 0; i < at; i++) factors[i]! *= f;
      truth.push({ kind: 'dividend', at, size: cash });
    }
  }
  for (let k = Math.floor(next() * 4); k > 0; k--) {
    const at = 5 + Math.floor(next() * (days - 10));
    if (truth.some(t => t.at === at || t.at - 1 === at)) continue;
    const decimal = next() < 0.3, off = decimal ? 10 : 1 + (0.002 + next() * 0.078) * (next() < 0.5 ? -1 : 1);
    old[at] = raw[at]! * off;
    truth.push({ kind: decimal ? 'decimal' : 'correction', at, size: off });
  }
  return { before: series('first download', old, decimalsFor(old)), after: series('later download', raw.map((v, i) => v * factors[i]!), 6), truth };
}
const decimalsFor = (_: number[]) => 2;
