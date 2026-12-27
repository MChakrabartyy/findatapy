import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Cause, Series, SeriesKind } from '../../src/engine/types.ts';
import { amount, day, minus } from './ui.tsx';

interface Point { date: string; time: number; old: number | null; now: number | null }
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function pointsOf(before: Series, after: Series): Point[] {
  const all = new Map<string, Point>();
  for (const r of before.rows) all.set(r.date, { date: r.date, time: time(r.date), old: r.value, now: null });
  for (const r of after.rows) { const p = all.get(r.date); if (p) p.now = r.value; else all.set(r.date, { date: r.date, time: time(r.date), old: null, now: r.value }); }
  return [...all.values()].sort((a, b) => a.time - b.time);
}

function ticks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count || 1, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * ten).find(s => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}
const monthYear = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Leaves out labels that would touch the one before. */
function spaced(all: { at: number; label: string }[], x: (t: number) => number, room: number) {
  let last = -Infinity;
  return all.filter(d => { const ok = x(d.at) - last >= room; if (ok) last = x(d.at); return ok; });
}
function dateTicks(from: number, to: number, room: number): { at: number; label: string }[] {
  const months = (to - from) / 2_629_800_000, most = Math.max(2, Math.floor(room / 74));
  const step = [1, 2, 3, 6, 12, 24, 60, 120, 240].find(s => months / s <= most) ?? 480;
  const d = new Date(from), out: { at: number; label: string }[] = [];
  for (let m = Math.ceil((d.getUTCFullYear() * 12 + d.getUTCMonth()) / step) * step; ; m += step) {
    const at = Date.UTC(Math.floor(m / 12), m % 12, 1);
    if (at > to) return out;
    if (at >= from) out.push({ at, label: step >= 12 ? String(Math.floor(m / 12)) : monthYear(at) });
  }
}

/** Joins the points of one side. Where many share a pixel, only the lowest and highest are drawn. */
function line(points: Point[], value: (p: Point) => number | null, x: (t: number) => number, y: (v: number) => number, width: number): string {
  const thin = points.length > width * 2;
  let path = '', pen = false, column = NaN, lo = 0, hi = 0;
  const flush = () => { if (!Number.isNaN(column)) { path += `${pen ? 'L' : 'M'}${column},${y(lo).toFixed(1)}L${column},${y(hi).toFixed(1)}`; pen = true; } };
  for (const p of points) {
    const v = value(p);
    if (v === null) { if (thin) { flush(); column = NaN; } pen = false; continue; }
    if (!thin) { path += `${pen ? 'L' : 'M'}${x(p.time).toFixed(1)},${y(v).toFixed(1)}`; pen = true; continue; }
    const at = Math.round(x(p.time));
    if (at !== column) { flush(); column = at; lo = hi = v; } else { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  if (thin) flush();
  return path;
}

export interface ChartProps { before: Series; after: Series; kind: SeriesKind; cause?: Cause | null; names?: [string, string]; unit?: string; height?: number; gap?: boolean }

/** Both versions on one scale, with the distance between them underneath. */
export function VersionChart({ before, after, kind, cause, names = ['Older version', 'Newer version'], unit, height = 300, gap = true }: ChartProps) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    seen.observe(box.current!); return () => seen.disconnect();
  }, []);
  const points = useMemo(() => pointsOf(before, after), [before, after]);
  const yearly = points.length < 2 || points[1]!.time - points[0]!.time > 300 * 86_400_000;
  const few = kind !== 'price' && points.length <= 60;
  const drawn = useMemo(() => {
    if (!width || !points.length) return null;
    const values = points.flatMap(p => [p.old, p.now]).filter((v): v is number => v !== null);
    if (!values.length) return null;
    let lo = values.reduce((a, b) => Math.min(a, b)), hi = values.reduce((a, b) => Math.max(a, b));
    if (few) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.06; if (!(few && lo === 0)) lo -= pad; hi += pad;
    const marks = ticks(lo, hi, 4), labels = marks.map(m => amount(m, unit).replace(/\.0+(?=\D|$)/, '')), left = Math.max(...labels.map(l => l.length)) * 7.3 + 12, right = few ? 16 : 10, top = 10;
    const from = points[0]!.time, to = points.at(-1)!.time, room = width - left - right, inset = few ? 14 : 0;
    const x = (t: number) => (to === from ? left + room / 2 : left + inset + ((t - from) / (to - from)) * (room - 2 * inset));
    const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (height - top - 6);
    const gaps = points.map(p => (p.old && p.now !== null && p.now * p.old >= 0 ? p.now / p.old - 1 : null)), known = gaps.filter((g): g is number => g !== null);
    let glo = Math.min(0, known.reduce((a, b) => Math.min(a, b), 0)), ghi = Math.max(0, known.reduce((a, b) => Math.max(a, b), 0));
    const flat = glo === ghi; if (flat) { glo = -0.01; ghi = 0.01; }
    const gy = (v: number) => 8 + (1 - (v - glo) / (ghi - glo)) * 58;
    const months = dateTicks(from, to, room);
    return { marks, labels, left, right, x, y, gaps, gy, glo, ghi, flat, dates: spaced(few ? points.map(p => ({ at: p.time, label: yearly ? p.date.slice(0, 4) : monthYear(p.time) })) : months.length > 1 ? months : [points[0]!, points.at(-1)!].map(p => ({ at: p.time, label: day(p.date) })), x, yearly ? 52 : 96), room,
      old: few ? '' : line(points, p => p.old, x, y, room), now: few ? '' : line(points, p => p.now, x, y, room),
      step: line(points.map((p, i) => ({ ...p, now: gaps[i]! })), p => p.now, x, gy, room) };
  }, [points, width, few, yearly, unit, height]);

  const nearest = (px: number) => {
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (drawn!.x(points[mid]!.time) < px) lo = mid; else hi = mid; }
    return Math.abs(drawn!.x(points[lo]!.time) - px) <= Math.abs(drawn!.x(points[hi]!.time) - px) ? lo : hi;
  };
  const move = (e: PointerEvent) => { if (drawn) setAt(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left)); };
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -20, PageDown: 20 }[e.key];
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? points.length - 1 : by ? Math.min(points.length - 1, Math.max(0, (at ?? (by > 0 ? -1 : points.length)) + by)) : null;
    if (e.key === 'Escape') setAt(null);
    if (to !== null) { e.preventDefault(); setAt(to); }
  };
  const p = at === null ? null : points[at], showGap = gap && !few, full = height + (showGap ? 104 : 0) + 24;
  const text = p ? `${day(p.date)}. ${names[0]} ${amount(p.old, unit)}. ${names[1]} ${amount(p.now, unit)}.` : '';
  const labelLeft = p && drawn ? drawn.x(p.time) > width / 2 : false;

  return (
    <div className="chart">
      <div className="legend"><span><i className="old" />{names[0]}</span><span><i className="new" />{names[1]}</span>{few && <span><i className="same" />Unchanged</span>}</div>
      <div ref={box} className="plot" style={{ height: full }} tabIndex={0} role="group"
        aria-label={`Chart of ${names[0].toLowerCase()} against ${names[1].toLowerCase()}. Use the arrow keys to read each date.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}>
        {drawn && <svg width={width} height={full} aria-hidden="true">
          {cause && <rect className="span" x={drawn.x(time(cause.from)) - (cause.from === cause.to ? 4 : 0)} width={Math.max(8, drawn.x(time(cause.to)) - drawn.x(time(cause.from)))} y={0} height={full - 24} />}
          {drawn.marks.map((m, i) => <g key={m}><line className={m === 0 ? 'zero' : 'grid'} x1={drawn.left} x2={width - drawn.right} y1={drawn.y(m)} y2={drawn.y(m)} /><text x={drawn.left - 8} y={drawn.y(m) + 4} textAnchor="end">{drawn.labels[i]}</text></g>)}
          {!few && <><path className="line old" d={drawn.old} /><path className="line new" d={drawn.now} /></>}
          {few && points.map((q, i) => {
            const x = drawn.x(q.time), same = q.old === q.now;
            return <g key={q.date} className={cause && (q.date < cause.from || q.date > cause.to) ? 'dim' : ''}>
              {!same && q.old !== null && q.now !== null && <line className="join" x1={x} x2={x} y1={drawn.y(q.old)} y2={drawn.y(q.now)} />}
              {q.old !== null && <circle className={same ? 'same' : 'old'} cx={x} cy={drawn.y(q.old)} r={at === i ? 6 : 4.5} />}
              {!same && q.now !== null && <circle className="new" cx={x} cy={drawn.y(q.now)} r={at === i ? 6 : 4.5} />}
            </g>;
          })}
          {showGap && <g transform={`translate(0 ${height + 24})`}>
            <text x={drawn.left} y={-2} className="caption">Newer against older</text>
            <line className="zero" x1={drawn.left} x2={width - drawn.right} y1={drawn.gy(0) + 6} y2={drawn.gy(0) + 6} />
            {(drawn.flat ? [] : [drawn.glo, drawn.ghi]).map(v => <text key={v} x={drawn.left - 8} y={drawn.gy(v) + 10} textAnchor="end">{v === 0 ? '0%' : minus(`${(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)}%`)}</text>)}
            <path className="line step" transform="translate(0 6)" d={drawn.step} />
          </g>}
          {drawn.dates.map(d => <text key={d.at} x={drawn.x(d.at)} y={full - 6} textAnchor={drawn.x(d.at) > width - 40 ? 'end' : drawn.x(d.at) < drawn.left + 4 ? 'start' : 'middle'}>{d.label}</text>)}
          {p && <g><line className="cross" x1={drawn.x(p.time)} x2={drawn.x(p.time)} y1={0} y2={full - 24} />
            {!few && p.old !== null && <circle className="old" cx={drawn.x(p.time)} cy={drawn.y(p.old)} r={4.5} />}
            {!few && p.now !== null && <circle className="new" cx={drawn.x(p.time)} cy={drawn.y(p.now)} r={4.5} />}</g>}
        </svg>}
        {p && drawn && <div className="tip" style={labelLeft ? { right: width - drawn.x(p.time) + 12 } : { left: drawn.x(p.time) + 12 }}>
          <strong>{day(p.date)}</strong><span><i className="old" />{names[0]}<b>{amount(p.old, unit)}</b></span><span><i className="new" />{names[1]}<b>{amount(p.now, unit)}</b></span>
          {drawn.gaps[at!] !== null && drawn.gaps[at!] !== 0 && <span className="diff">Difference<b>{minus(`${(drawn.gaps[at!]! * 100).toFixed(2)}%`)}</b></span>}</div>}
        <span className="visually-hidden" aria-live="polite">{text}</span>
      </div>
    </div>
  );
}
