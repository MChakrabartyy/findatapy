import type { Row, Series } from './types.ts';

export class ParseError extends Error {}

export interface Table { headers: string[]; records: { cells: string[]; line: number }[] }
export interface ParseOptions { name?: string; dateColumn?: string; valueColumn?: string; maxRows?: number }

const MAX_COLUMNS = 200;

/** RFC 4180 fields, plus the semicolon and tab files spreadsheets export. */
export function readTable(text: string): Table {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const count = (d: string) => first.split(d).length;
  const delimiter = [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const records: Table['records'] = [];
  let cells: string[] = [], cell = '', quoted = false, line = 1, start = 1;
  const endRow = () => {
    cells.push(cell); cell = '';
    if (cells.some(c => c.trim())) records.push({ cells: cells.map(c => c.trim()), line: start });
    cells = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else { cell += ch; if (ch === '\n') line++; }
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === delimiter) { cells.push(cell); cell = ''; }
    else if (ch === '\n') { endRow(); line++; start = line; }
    else if (ch !== '\r') cell += ch;
  }
  if (quoted) throw new ParseError(`A quotation mark opened on line ${start} is never closed.`);
  endRow();
  if (records.length < 2) throw new ParseError('The file needs a header row and at least one row of data.');
  const headers = records.shift()!.cells;
  if (headers.length > MAX_COLUMNS) throw new ParseError(`This file has ${headers.length.toLocaleString('en-US')} columns. The limit is ${MAX_COLUMNS}.`);
  if (headers.every(h => h === '' || !Number.isNaN(Number(h)))) throw new ParseError('The first line must name the columns, for example "date,close".');
  return { headers, records };
}

const DATE_NAME = /^(date|day|time|timestamp|datetime|period|observation_date|trade.?date|end)$/i;

export function guessColumns(table: Table): { date: string; values: string[] } {
  const { headers, records } = table;
  const sample = records.slice(0, 40);
  const looksDate = (i: number) => sample.every(r => toIso(r.cells[i] ?? '', 'mdy') !== null);
  const looksNumber = (i: number) => sample.some(r => r.cells[i]) && sample.every(r => toNumber(r.cells[i] ?? '') !== undefined);
  let d = headers.findIndex((h, i) => DATE_NAME.test(h) && looksDate(i));
  if (d < 0) d = headers.findIndex((_, i) => looksDate(i));
  if (d < 0) throw new ParseError('No date column found. Dates should look like 2016-05-05.');
  const values = headers.filter((h, i) => i !== d && h && looksNumber(i));
  if (!values.length) throw new ParseError('No column of numbers found next to the dates.');
  const rank = (h: string) => {
    const n = h.toLowerCase().replace(/[^a-z]/g, '');
    return /^(.*)?close$/.test(n) && !/adj/.test(n) ? 0 : /adj/.test(n) ? 1 : /price|value|last/.test(n) ? 2 : 3;
  };
  return { date: headers[d]!, values: values.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map(v => v.h) };
}

type Order = 'mdy' | 'dmy';
const pad = (n: string) => n.padStart(2, '0');

function toIso(raw: string, order: Order): string | null {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(raw) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  let y: string, mo: string, d: string;
  if (m) [, y, mo, d] = m as unknown as [string, string, string, string];
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T ].*)?$/.exec(raw))) {
    const [, a, b, year] = m as unknown as [string, string, string, string];
    y = year; [mo, d] = order === 'mdy' ? [a, b] : [b, a];
    if (+mo > 12 && +d <= 12) [mo, d] = [d, mo];
  } else return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(+t) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** A number, null for a blank cell, undefined for anything else. */
function toNumber(raw: string): number | null | undefined {
  // No real number is this long, and the patterns below slow down badly on one that is.
  if (raw.length > 40) return undefined;
  if (raw === '' || /^(na|n\/a|nan|null|none|-|\.)$/i.test(raw)) return null;
  const negative = /^\(.*\)$/.test(raw);
  const plain = raw.replace(/^\((.*)\)$/, '$1').replace(/[$€£¥\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain)) return undefined;
  return negative ? -Number(plain) : Number(plain);
}

export const placesOf = (n: number) => {
  const s = String(n), e = /e-(\d+)$/.exec(s);
  return (s.replace(/e.*$/, '').split('.')[1] ?? '').length + (e ? Number(e[1]) : 0);
};

export function toSeries(table: Table, options: ParseOptions = {}): Series {
  const guess = options.dateColumn && options.valueColumn ? null : guessColumns(table);
  const dateColumn = options.dateColumn ?? guess!.date;
  const valueColumn = options.valueColumn ?? guess!.values[0]!;
  const di = table.headers.indexOf(dateColumn), vi = table.headers.indexOf(valueColumn);
  if (di < 0) throw new ParseError(`There is no column named "${dateColumn}".`);
  if (vi < 0) throw new ParseError(`There is no column named "${valueColumn}".`);
  if (options.maxRows && table.records.length > options.maxRows)
    throw new ParseError(`This file has ${table.records.length.toLocaleString('en-US')} rows. The limit here is ${options.maxRows.toLocaleString('en-US')}.`);

  // 13/05/2016 can only be day first, and one such row settles the whole file.
  let order: Order = 'mdy';
  let dayFirst = false, monthFirst = false;
  for (const r of table.records) {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(r.cells[di] ?? '');
    if (m && +m[1]! > 12) dayFirst = true;
    if (m && +m[2]! > 12) monthFirst = true;
  }
  if (dayFirst && monthFirst) throw new ParseError('Some dates are day first and others month first. Use dates like 2016-05-05.');
  if (dayFirst) order = 'dmy';

  const seen = new Map<string, number>();
  const rows: Row[] = table.records.map(({ cells, line }) => {
    const date = toIso(cells[di] ?? '', order);
    if (!date) throw new ParseError(`Line ${line}: "${(cells[di] ?? '').slice(0, 30)}" is not a date.`);
    const before = seen.get(date);
    if (before) throw new ParseError(`${date} appears twice, on lines ${before} and ${line}. Each date can have one value.`);
    seen.set(date, line);
    const raw = cells[vi] ?? '', value = toNumber(raw);
    if (value === undefined) throw new ParseError(`Line ${line}: "${raw.slice(0, 30)}" is not a number.`);
    const decimals = /\.(\d+)\D*$/.exec(raw);
    return { date, value, line, places: value === null ? 0 : /e/i.test(raw) ? placesOf(value) : decimals?.[1]?.length ?? 0 };
  });
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { name: options.name ?? 'file', column: valueColumn, rows };
}

export const parseCsv = (text: string, options?: ParseOptions) => toSeries(readTable(text), options);
