import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { guessColumns, readTable, toSeries, ParseError, type Table } from '../../src/engine/parse.ts';
import type { Series } from '../../src/engine/types.ts';

export const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
export const int = (n: number) => n.toLocaleString('en-US');
export const minus = (s: string) => s.replace('-', '\u2212');
export const share = (part: number, whole: number) => `${((part / whole) * 100).toFixed(1)}%`;
/** Short enough for an axis or a table, exact enough to compare. */
export function amount(v: number | null | undefined, unit?: string): string {
  if (v == null) return 'blank';
  const size = Math.abs(v), sign = v < 0 ? '\u2212' : '', dollars = unit?.startsWith('USD') ? '$' : '';
  if (unit && unit !== 'USD/shares' && size >= 1e6) {
    const [by, name] = size >= 1e9 ? [1e9, 'bn'] : [1e6, 'm'];
    return `${sign}${dollars}${(size / by).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 3 })}${name}`;
  }
  return `${sign}${dollars}${size.toLocaleString('en-US', { minimumFractionDigits: unit === 'USD/shares' ? 2 : 0, maximumFractionDigits: 6 })}`;
}
export const percent = (v: number | null, digits = 1) => (v === null ? 'n/a' : minus(`${(v * 100).toFixed(digits)}%`));

export function useTitle(title: string) { useEffect(() => { document.title = title === 'Printshift' ? title : `${title} | Printshift`; }, [title]); }

export const Logo = () => (
  <svg className="logo" viewBox="0 0 30 20" aria-hidden="true"><circle cx="10.5" cy="10" r="9" fill="#0a4dff" /><circle cx="19.5" cy="10" r="9" fill="#ff4a36" style={{ mixBlendMode: 'multiply' }} /></svg>
);
export const Problem = ({ children }: { children: ReactNode }) => <p className="problem" role="alert">{children}</p>;
export const Waiting = ({ children = 'Loading' }: { children?: ReactNode }) => <p className="waiting" role="status">{children}</p>;

export function Copy({ text, children = 'Copy' }: { text: string; children?: ReactNode }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  useEffect(() => { if (state === 'idle') return; const t = setTimeout(() => setState('idle'), 2000); return () => clearTimeout(t); }, [state]);
  return <button type="button" className="button small" onClick={() => navigator.clipboard.writeText(text).then(() => setState('done'), () => setState('failed'))}>
    {state === 'done' ? 'Copied' : state === 'failed' ? 'Select and copy it' : children}</button>;
}
export function Code({ children, label }: { children: string; label: string }) {
  return <figure className="code"><figcaption>{label}<Copy text={children} /></figcaption><pre tabIndex={0}><code>{children}</code></pre></figure>;
}

export interface Loaded { file: string; table: Table; column: string; columns: string[]; series: Series }
const MAX_BYTES = 25_000_000;
const pick = (file: string, table: Table, column?: string): Loaded => {
  const { date, values } = guessColumns(table), chosen = column ?? values[0]!;
  return { file, table, column: chosen, columns: values, series: toSeries(table, { name: file, dateColumn: date, valueColumn: chosen }) };
};
export const load = (file: string, text: string, column?: string) => pick(file, readTable(text), column);
export const withColumn = (l: Loaded, column: string) => pick(l.file, l.table, column);
export const why = (error: unknown) => (error instanceof ParseError ? error.message : 'This file could not be read as text. Export it as CSV and try again.');

/** A place to choose or drop one file. It is read here and goes nowhere. */
export function FileDrop({ label, hint, tone, loaded, onLoad, onColumn }: {
  label: string; hint: string; tone: 'old' | 'new' | 'plain'; loaded: Loaded | null; onLoad: (l: Loaded) => void; onColumn: (c: string) => void;
}) {
  const id = useId(), input = useRef<HTMLInputElement>(null), [over, setOver] = useState(false), [problem, setProblem] = useState('');
  const take = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    if (/\.(xlsx?|numbers|ods|parquet|zip)$/i.test(file.name)) return setProblem('This is not a CSV file. Export it as CSV and try again.');
    if (file.size > MAX_BYTES) return setProblem('This file is over 25 MB. Export only the dates and the column you want to compare.');
    try { onLoad(load(file.name, await file.text())); } catch (error) { setProblem(why(error)); }
  };
  return (
    <div className={`drop ${tone}${over ? ' over' : ''}${loaded ? ' filled' : ''}`}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}>
      <label htmlFor={id}>{label}</label>
      <p className="hint">{loaded ? <><strong>{loaded.file}</strong> {int(loaded.series.rows.length)} rows, {day(loaded.series.rows[0]!.date)} to {day(loaded.series.rows.at(-1)!.date)}</> : hint}</p>
      <input id={id} ref={input} type="file" className="visually-hidden" accept=".csv,.tsv,.txt,text/csv" onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="row">
        <button type="button" className="button small" onClick={() => input.current?.click()}>{loaded ? 'Choose another' : 'Choose a CSV'}</button>
        {loaded && loaded.columns.length > 1 && <label className="inline">Column <select value={loaded.column} onChange={e => onColumn(e.target.value)}>{loaded.columns.map(c => <option key={c}>{c}</option>)}</select></label>}
      </div>
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
}
