import { useMemo, useState, type ReactNode } from 'react';
import type { Cause, Certainty, Effect, Report, Series } from '../../src/engine/types.ts';
import type { Filed } from './api.ts';
import { VersionChart } from './chart.tsx';
import { amount, day, int, percent } from './ui.tsx';

export const SURE: Record<Certainty, string> = { strong: 'Close fit', possible: 'Possible', unknown: 'Unexplained' };
const PAGE = 25;

const effect = (e: Effect, v: number | null, unit?: string) => (e.format === 'percent' ? percent(v) : v === null ? 'n/a' : unit ? amount(Number(v.toPrecision(5)), unit) : v.toLocaleString('en-US', { maximumFractionDigits: 2 }).replace('-', '\u2212'));

export function Effects({ effects, unit, names = ['Older', 'Newer'] }: { effects: Effect[]; unit?: string; names?: [string, string] }) {
  if (!effects.length) return null;
  return <table className="effects"><caption>What you would have measured</caption>
    <thead><tr><th scope="col"><span className="visually-hidden">Measure</span></th><th scope="col">{names[0]}</th><th scope="col">{names[1]}</th></tr></thead>
    <tbody>{effects.map(e => { const a = effect(e, e.before, unit), b = effect(e, e.after, unit); return <tr key={e.label}><th scope="row">{e.label}</th><td>{a}</td><td className={a === b ? '' : 'moved'}>{b}</td></tr>; })}</tbody></table>;
}

export function Causes({ causes, chosen, onChoose, first = 12 }: { first?: number; causes: Cause[]; chosen: string | null; onChoose: (id: string | null) => void }) {
  const [all, setAll] = useState(false), shown = all ? causes : causes.slice(0, first);
  return <><ol className="causes">{shown.map(c => (
    <li key={c.id}><button type="button" aria-pressed={chosen === c.id} onClick={() => onChoose(chosen === c.id ? null : c.id)}>
      <span className="cause-title">{c.title}</span><span className={`sure ${c.certainty}`}>{SURE[c.certainty]}</span>
      <span className="cause-detail">{c.detail}</span></button></li>))}</ol>
    {causes.length > first && !all && <button type="button" className="link" onClick={() => setAll(true)}>Show all {int(causes.length)} causes</button>}</>;
}

function exportCsv(report: Report, name: string) {
  const title = new Map(report.causes.map(c => [c.id, c.title])), quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const text = `date,older,newer,older_line,newer_line,causes\n${report.changes.map(c => [c.date, c.before?.value ?? '', c.after?.value ?? '', c.before?.line ?? '', c.after?.line ?? '', quote(c.causes.map(id => title.get(id)).join('; '))].join(',')).join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' })), a = document.createElement('a');
  a.href = url; a.download = `${name}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ReportProps { report: Report; before: Series; after: Series; names?: [string, string]; unit?: string; sources?: Record<string, { before: Filed; after: Filed }>; actions?: ReactNode; heading?: 1 | 2 }

export function ReportView({ report, before, after, names, unit, sources, actions, heading = 2 }: ReportProps) {
  const [chosen, setChosen] = useState<string | null>(null), [page, setPage] = useState(0), [find, setFind] = useState('');
  const cause = report.causes.find(c => c.id === chosen) ?? null;
  const rows = useMemo(() => report.changes.filter(c => (!chosen || c.causes.includes(chosen)) && c.date.startsWith(find.trim())), [report, chosen, find]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), at = Math.min(page, pages - 1), title = new Map(report.causes.map(c => [c.id, c.title]));
  const choose = (id: string | null) => { setChosen(id); setPage(0); };
  const H = heading === 1 ? 'h1' : 'h2', Sub = heading === 1 ? 'h2' : 'h3';
  const filed = (f: Filed) => <a className="filing" href={f.url} target="_blank" rel="noreferrer">{f.form}, {day(f.filed)}</a>;
  return (
    <section className="report">
      <div className="report-top"><H className="finding">{report.headline}</H>{actions && <div className="row">{actions}</div>}</div>
      <VersionChart before={before} after={after} kind={report.kind} cause={cause} names={names} unit={unit} />
      {report.changes.length > 0 && <>
        <div className="report-body">
          <div><Sub>Likely causes</Sub><p className="note">Worked out from the numbers alone. Choose one to see it on the chart.</p><Causes causes={report.causes} chosen={chosen} onChoose={choose} /></div>
          <Effects effects={report.effects} unit={unit} names={names} />
        </div>
        <div className="table-top"><Sub>{cause ? `Rows moved by: ${cause.title}` : 'Every row that changed'}</Sub>
          <div className="row"><label className="inline">Find a date <input type="text" inputMode="numeric" placeholder="2016-05" size={11} value={find} onChange={e => { setFind(e.target.value); setPage(0); }} /></label>
            {cause && <button type="button" className="button small" onClick={() => choose(null)}>Show all rows</button>}
            <button type="button" className="button small" onClick={() => exportCsv(report, 'printshift-changes')}>Download CSV</button></div></div>
        <div className="scroll" tabIndex={0} role="group" aria-label="Changed rows"><table className="rows">
          <thead><tr><th scope="col">Date</th><th scope="col" className="num">{names?.[0] ?? 'Older'}</th><th scope="col" className="num">{names?.[1] ?? 'Newer'}</th><th scope="col" className="num">Difference</th><th scope="col">Cause</th></tr></thead>
          <tbody>{rows.slice(at * PAGE, (at + 1) * PAGE).map(c => {
            const b = c.before?.value, a = c.after?.value, s = sources?.[c.date];
            return <tr key={c.date}><th scope="row">{day(c.date)}</th>
              <td className="num">{c.before ? amount(b, unit) : 'no row'}{s && filed(s.before)}</td><td className="num">{c.after ? amount(a, unit) : 'no row'}{s && filed(s.after)}</td>
              <td className="num">{b && a != null && a * b >= 0 ? percent(a / b - 1, 2) : ''}</td>
              <td>{c.causes.length > 2 ? `${title.get(c.causes[0]!)} and ${c.causes.length - 1} more` : c.causes.map(id => title.get(id)).join(', ')}</td></tr>;
          })}</tbody></table></div>
        {!rows.length && <p className="note">No changed row matches that date.</p>}
        {pages > 1 && <nav className="pages" aria-label="Pages of rows"><button type="button" className="button small" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
          <span>{int(at * PAGE + 1)} to {int(Math.min(rows.length, (at + 1) * PAGE))} of {int(rows.length)}</span><button type="button" className="button small" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>Next</button></nav>}
      </>}
    </section>
  );
}
