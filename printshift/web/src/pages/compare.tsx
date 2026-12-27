import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { compareSeries } from '../../../src/engine/compare.ts';
import type { SeriesKind } from '../../../src/engine/types.ts';
import { shared, share, unshare, type Series } from '../api.ts';
import { appleAfter, appleBefore } from '../examples.ts';
import { ReportView } from '../report.tsx';
import { Copy, FileDrop, Problem, Waiting, day, int, useTitle, withColumn, type Loaded } from '../ui.tsx';

const SHARE_ROWS = 20_000, FIGURE_ROWS = 2_000;
export const KINDS: Record<SeriesKind, string> = { price: 'Market prices', figure: 'Reported figures', shares: 'Share counts' };
const tokens = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('printshift.reports') ?? '{}') as Record<string, string>; } catch { return {}; } };
const keep = (all: Record<string, string>) => { try { localStorage.setItem('printshift.reports', JSON.stringify(all)); } catch { /* Private windows may refuse. The page then shows the token. */ } };

export function Compare() {
  useTitle('Compare files');
  const given = useLocation().state as { older?: Loaded; newer?: Loaded } | null;
  const [older, setOlder] = useState<Loaded | null>(given?.older ?? null), [newer, setNewer] = useState<Loaded | null>(given?.newer ?? null), [kind, setKind] = useState<SeriesKind>('price');
  const tooMany = kind !== 'price' && [older, newer].some(l => l && l.series.rows.length > FIGURE_ROWS);
  const result = useMemo(() => (older && newer && !tooMany ? compareSeries(older.series, newer.series, kind) : null), [older, newer, kind, tooMany]);
  const example = () => { setKind('price'); setOlder(appleBefore); setNewer(appleAfter); };
  return <div className="wrap page">
    <h1>Compare two versions of a file</h1>
    <p className="lead">Each file needs a date column and a column of numbers. Files are read in your browser and are not uploaded unless you share a report. {!older && !newer && <button type="button" className="link" onClick={example}>Try it with Apple’s prices</button>}</p>
    <div className="drops">
      <FileDrop tone="old" label="Older version" hint="Drop a CSV here, or choose one" loaded={older} onLoad={setOlder} onColumn={c => setOlder(withColumn(older!, c))} />
      <FileDrop tone="new" label="Newer version" hint="Drop a CSV here, or choose one" loaded={newer} onLoad={setNewer} onColumn={c => setNewer(withColumn(newer!, c))} />
    </div>
    <div className="row controls"><label className="inline">These are <select value={kind} onChange={e => setKind(e.target.value as SeriesKind)}>{Object.entries(KINDS).map(([k, name]) => <option key={k} value={k}>{name.toLowerCase()}</option>)}</select></label>
      {older && !newer && older.columns.length > 1 && <button type="button" className="link" onClick={() => setNewer(withColumn(older, older.columns.find(c => c !== older.column)!))}>Compare two columns of this file</button>}
      {older && newer && <button type="button" className="link" onClick={() => { setOlder(newer); setNewer(older); }}>Swap the two</button>}
      {(older || newer) && <button type="button" className="link" onClick={() => { setOlder(null); setNewer(null); }}>Start again</button>}</div>
    {tooMany && <Problem>Reported figures and share counts can have up to {int(FIGURE_ROWS)} rows. Choose “market prices” for a daily series.</Problem>}
    {result && <ReportView key={`${older!.file}/${older!.column}/${newer!.file}/${newer!.column}/${kind}`} report={result} before={older!.series} after={newer!.series} actions={<Share before={older!.series} after={newer!.series} kind={kind} />} />}
  </div>;
}

function Share({ before, after, kind }: { before: Series; after: Series; kind: SeriesKind }) {
  const [state, setState] = useState<{ step: 'idle' | 'ask' | 'saving' } | { step: 'done'; id: string; until: string } | { step: 'failed'; message: string }>({ step: 'idle' });
  if (Math.max(before.rows.length, after.rows.length) > SHARE_ROWS) return <span className="note">Reports over {int(SHARE_ROWS)} rows cannot be shared.</span>;
  if (state.step === 'done') { const link = `${location.origin}/r/${state.id}`; return <span className="row"><Link to={`/r/${state.id}`}>{link.replace(/^https?:\/\//, '')}</Link><Copy text={link}>Copy link</Copy></span>; }
  const send = async () => {
    setState({ step: 'saving' });
    try { const r = await share(before, after, kind); keep({ ...tokens(), [r.id]: r.delete_token }); setState({ step: 'done', id: r.id, until: r.expires_at }); }
    catch (error) { setState({ step: 'failed', message: (error as Error).message }); }
  };
  if (state.step === 'idle') return <button type="button" className="button" onClick={() => setState({ step: 'ask' })}>Share this report</button>;
  return <div className="confirm"><p>This uploads the dates and values from both files. Anyone with the link can see them for 90 days, and you can delete the report sooner from this browser.</p>
    {state.step === 'failed' && <Problem>{state.message}</Problem>}
    <span className="row"><button type="button" className="button main" disabled={state.step === 'saving'} onClick={send}>{state.step === 'saving' ? 'Uploading' : 'Upload and get a link'}</button>
      <button type="button" className="button" disabled={state.step === 'saving'} onClick={() => setState({ step: 'idle' })}>Cancel</button></span></div>;
}

export function SharedReport() {
  useTitle('Shared report');
  const { id = '' } = useParams(), go = useNavigate(), [data, setData] = useState<{ kind: SeriesKind; before: Series; after: Series } | null>(null), [problem, setProblem] = useState(''), [sure, setSure] = useState(false);
  useEffect(() => {
    const stop = new AbortController(); setData(null); setProblem('');
    shared(id, stop.signal).then(setData, e => { if (!stop.signal.aborted) setProblem((e as Error).message); });
    return () => stop.abort();
  }, [id]);
  const report = useMemo(() => data && compareSeries(data.before, data.after, data.kind), [data]);
  const token = tokens()[id];
  const remove = async () => {
    try { await unshare(id, token!); const { [id]: _, ...rest } = tokens(); keep(rest); go('/compare'); } catch (e) { setProblem((e as Error).message); }
  };
  if (problem) return <div className="wrap page"><h1>This report could not be opened</h1><Problem>{problem}</Problem><p>Reports are kept for 90 days, and whoever shared one can delete it sooner. <Link to="/compare">Compare two files</Link></p></div>;
  if (!data || !report) return <div className="wrap page"><Waiting>Opening the report</Waiting></div>;
  return <div className="wrap page"><p className="crumb">Shared report: {data.before.name} against {data.after.name}, {day(data.before.rows[0]!.date)} to {day(data.after.rows.at(-1)!.date)}</p>
    <ReportView heading={1} report={report} before={data.before} after={data.after} actions={<><Copy text={location.href}>Copy link</Copy>
      {token && (sure ? <button type="button" className="button small danger" onClick={remove}>Delete it for everyone</button> : <button type="button" className="button small" onClick={() => setSure(true)}>Delete</button>)}</>} /></div>;
}
