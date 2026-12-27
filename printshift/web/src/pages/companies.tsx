import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import study from '../../../data/filings-study.json';
import { COMPANIES, MEASURES } from '../../../src/server/companies.ts';
import { company, type CompanyComparison } from '../api.ts';
import { ReportView } from '../report.tsx';
import { Problem, Waiting, day, int, share, useTitle } from '../ui.tsx';

type Counts = Record<string, { figures: number; changed: number }>;
const counts = study.companies as Counts, available = study.available as Record<string, string[]>;

export function Companies() {
  useTitle('Company filings');
  const [find, setFind] = useState(''), [order, setOrder] = useState<'changed' | 'name'>('changed');
  const part = (t: string) => counts[t]!.changed / counts[t]!.figures, most = Math.max(...Object.keys(COMPANIES).map(part)), q = find.trim().toLowerCase();
  const rows = Object.entries(COMPANIES).filter(([t, c]) => `${t} ${c.name}`.toLowerCase().includes(q)).sort(([a, x], [b, y]) => (order === 'name' ? x.name.localeCompare(y.name) : part(b) - part(a)));
  const kinds = Object.entries(study.measures).map(([id, m]) => ({ id, ...m })).sort((a, b) => b.changed / b.figures - a.changed / a.figures);
  return <div className="wrap page">
    <h1>{int(study.total.changed)} of {int(study.total.figures)} yearly figures changed after they were first reported</h1>
    <p className="lead">Checked on {day(study.run)} for {study.total.companies} large US companies, using the figures in their SEC annual and quarterly reports. {study.total.split} of the changes fit a stock split. For most of the rest, only the filing itself can say why.</p>
    <div className="row controls"><label className="inline">Find a company <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Nike or NKE" /></label>
      <label className="inline">Sort by <select value={order} onChange={e => setOrder(e.target.value as 'name')}><option value="changed">share changed</option><option value="name">name</option></select></label></div>
    <table className="rows companies"><thead><tr><th scope="col">Company</th><th scope="col" className="num">Figures checked</th><th scope="col" className="num">Changed</th><th scope="col">Share changed</th></tr></thead>
      <tbody>{rows.map(([t, c]) => <tr key={t}><th scope="row"><Link to={`/companies/${t}/${available[t]!.includes('net-income') ? 'net-income' : available[t]![0]}`}>{c.name}</Link> <span className="note">{t}</span></th>
        <td className="num">{counts[t]!.figures}</td><td className="num">{counts[t]!.changed}</td><td><span className="bar"><i style={{ width: `${(part(t) / most) * 100}%` }} /></span>{share(counts[t]!.changed, counts[t]!.figures)}</td></tr>)}</tbody></table>
    {!rows.length && <p className="note">No company here matches “{find}”. Only these {study.total.companies} are covered so far.</p>}
    <h2>Which figures change most</h2>
    <table className="rows"><thead><tr><th scope="col">Figure</th><th scope="col" className="num">Checked</th><th scope="col" className="num">Changed</th><th scope="col" className="num">Fits a split</th><th scope="col" className="num">Share changed</th></tr></thead>
      <tbody>{kinds.map(m => <tr key={m.id}><th scope="row">{MEASURES[m.id]!.name}</th><td className="num">{m.figures}</td><td className="num">{m.changed}</td><td className="num">{m.split}</td><td className="num">{share(m.changed, m.figures)}</td></tr>)}</tbody></table>
    <p className="note">“First reported” means the first time a figure appears in the SEC’s structured data, which starts around 2009. For earlier years the original report may be older. Only figures stated in at least two filings are counted. The causes were assigned by Printshift and have not been checked by hand against each filing.</p>
  </div>;
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
export function Company() {
  const { ticker = '', measure = '' } = useParams(), [query, setQuery] = useSearchParams(), go = useNavigate();
  const [data, setData] = useState<{ key: string; value: CompanyComparison } | null>(null), [problem, setProblem] = useState<{ key: string; message: string } | null>(null);
  const T = ticker.toUpperCase(), known = COMPANIES[T], about = MEASURES[measure];
  useTitle(known && about ? `${known.name}, ${about.name.toLowerCase()}` : 'Company filings');
  const from = query.get('from') ?? 'first', to = query.get('to') ?? 'latest', period = query.get('period') ?? 'year', key = `${T}/${measure}?${from}/${to}/${period}`;
  useEffect(() => {
    if (!known || !about) return;
    const stop = new AbortController(); setProblem(null);
    company(T, measure, new URLSearchParams({ from, to, period }), stop.signal).then(value => setData({ key, value }), e => { if (!stop.signal.aborted) setProblem({ key, message: (e as Error).message }); });
    return () => stop.abort();
  }, [key]);
  if (!known || !about) return <div className="wrap page"><h1>That company or figure is not covered</h1><p>Printshift reads {study.total.companies} companies. <Link to="/companies">See the list</Link></p></div>;
  const set = (name: string, value: string, usual: string) => setQuery(q => { if (value === usual) q.delete(name); else q.set(name, value); return q; }, { replace: true });
  const now = data?.key === key ? data.value : null;
  const label = (v: string) => (v === 'first' ? 'First reported' : v === 'latest' ? 'Latest filing' : `Known on ${day(v)}`);
  const moment = (name: 'from' | 'to', value: string, usual: string, text: string) => (
    <span className="inline"><label className="inline">{text} <select value={isDay(value) ? 'date' : value} onChange={e => set(name, e.target.value === 'date' ? '2015-12-31' : e.target.value, usual)}><option value="first">as first reported</option><option value="latest">as in the latest filing</option><option value="date">as known on a date</option></select></label>
      {isDay(value) && <input type="date" aria-label={`${text} date`} defaultValue={value} min="2009-01-01" max={new Date().toISOString().slice(0, 10)} onChange={e => { if (isDay(e.target.value) && e.target.value >= '2009-01-01') set(name, e.target.value, usual); }} />}</span>);
  return <div className="wrap page">
    <p className="crumb"><Link to="/companies">Company filings</Link></p>
    <h1>{known.name}: {about.name.toLowerCase()}</h1>
    <div className="row controls">
      <label className="inline">Company <select value={T} onChange={e => { const t = e.target.value; go(`/companies/${t}/${available[t]!.includes(measure) ? measure : available[t]![0]}?${query}`); }}>{Object.entries(COMPANIES).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([t, c]) => <option key={t} value={t}>{c.name}</option>)}</select></label>
      <label className="inline">Figure <select value={measure} onChange={e => go(`/companies/${T}/${e.target.value}?${query}`)}>{available[T]!.concat(available[T]!.includes(measure) ? [] : [measure]).map(m => <option key={m} value={m}>{MEASURES[m]!.name}</option>)}</select></label>
      <label className="inline">Every <select value={period} onChange={e => set('period', e.target.value, 'year')}><option value="year">year</option><option value="quarter">quarter</option></select></label>
    </div>
    <div className="row controls">{moment('from', from, 'first', 'Compare')}{moment('to', to, 'latest', 'with')}</div>
    {problem?.key === key ? <Problem>{problem.message}</Problem> : !now ? <Waiting>Reading the filings</Waiting> : <>
      {now.stale && <p className="note">The SEC did not answer just now, so this is the last copy, from {day(now.fetched_at)}.</p>}
      <ReportView key={key} report={now.report} before={now.before} after={now.after} unit={now.measure.unit} names={[label(from), label(to)]} sources={now.sources} />
      <p className="note">From the SEC’s structured filing data, read {day(now.fetched_at)}. That data starts around 2009, so for earlier years “first reported” means its first appearance there.{now.newPeriods > 0 && ` ${now.newPeriods} newer ${now.newPeriods === 1 ? 'period is' : 'periods are'} left out because only one side has ${now.newPeriods === 1 ? 'it' : 'them'}.`}</p></>}
  </div>;
}
