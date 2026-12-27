import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { compareSeries } from '../../../src/engine/compare.ts';
import { RequestError, library, type Dataset as Data, type Series, type SeriesKind } from '../api.ts';
import { ReportView } from '../report.tsx';
import { Copy, FileDrop, Problem, Waiting, amount, day, int, useTitle, withColumn, type Loaded } from '../ui.tsx';
import { KINDS } from './compare.tsx';

const NAME = 'printshift.workspace';
function useKey() {
  const [key, set] = useState(() => { try { return localStorage.getItem(NAME); } catch { return null; } });
  return [key, (k: string | null) => { try { if (k) localStorage.setItem(NAME, k); else localStorage.removeItem(NAME); } catch { /* The key still works until the page closes. */ } set(k); }] as const;
}
const say = (e: unknown) => (e as Error).message;

export function Library() {
  useTitle('Library');
  const [key, setKey] = useKey(), [sets, setSets] = useState<Data[] | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), [fresh, setFresh] = useState(false), [ending, setEnding] = useState(false), go = useNavigate();
  useEffect(() => {
    if (!key) { setSets(null); return; }
    const stop = new AbortController();
    library.datasets(key, stop.signal).then(d => { setSets(d); setProblem(''); }, e => { if (stop.signal.aborted) return; setProblem(say(e)); if (e instanceof RequestError && e.status === 401) setKey(null); });
    return () => stop.abort();
  }, [key]);
  const run = async (work: () => Promise<void>) => { setBusy(true); setProblem(''); try { await work(); } catch (e) { setProblem(say(e)); } finally { setBusy(false); } };
  const open = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const k = String(new FormData(e.currentTarget).get('key')).trim(); if (k) { setFresh(false); setKey(k); } };
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(async () => { const d = await library.add(key!, String(f.get('name')), f.get('kind') as SeriesKind); go(`/library/${d.id}`); }); };

  if (!key) return <div className="wrap page">
    <h1>Keep every version you download</h1>
    <p className="lead">Save each new download of the same data to a dataset. Later you can compare any two versions, or see what a price was on the day you used it.</p>
    {problem && <Problem>{problem}</Problem>}
    <div className="two start"><div><h2>Start a library</h2><p>There is no account or email. You get one private key, and whoever has it can open the library.</p>
      <button type="button" className="button main" disabled={busy} onClick={() => run(async () => { const w = await library.create(); setFresh(true); setKey(w.key); })}>{busy ? 'Creating' : 'Create a library'}</button></div>
      <form onSubmit={open}><h2>Open yours</h2><label htmlFor="key">Library key</label><input id="key" name="key" type="password" autoComplete="off" placeholder="ps_" required /><button className="button">Open</button></form></div>
  </div>;
  return <div className="wrap page">
    <h1>Your library</h1>
    {fresh && <div className="confirm"><p><strong>Save your key now.</strong> It cannot be shown again or recovered once you leave this browser.</p><p className="row"><code>{key}</code><Copy text={key}>Copy key</Copy></p></div>}
    {problem && <Problem>{problem}</Problem>}
    {!sets ? !problem && <Waiting>Opening your library</Waiting> : <>
      {sets.length > 0 ? <table className="rows"><thead><tr><th scope="col">Dataset</th><th scope="col">Holds</th><th scope="col" className="num">Versions</th><th scope="col">Newest</th></tr></thead>
        <tbody>{sets.map(d => <tr key={d.id}><th scope="row"><Link to={`/library/${d.id}`}>{d.name}</Link></th><td>{KINDS[d.kind]}</td><td className="num">{d.versions.length}</td><td>{d.versions.length ? day(d.versions.at(-1)!.receivedAt) : 'None yet'}</td></tr>)}</tbody></table>
        : <p>No datasets yet. Name one below, then add the files you have for it.</p>}
      <form className="form-row" onSubmit={add}><h2>Add a dataset</h2><label>Name<input name="name" required maxLength={120} placeholder="Apple daily close" /></label><label>Holds<select name="kind">{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label><button className="button main" disabled={busy}>Add</button></form>
      <div className="row after"><Copy text={key}>Copy library key</Copy><button type="button" className="button small" onClick={() => { setKey(null); setFresh(false); }}>Close on this browser</button>
        {ending ? <button type="button" className="button small danger" disabled={busy} onClick={() => run(async () => { await library.remove(key); setEnding(false); setKey(null); })}>Delete all {sets.length} datasets for good</button> : <button type="button" className="button small" onClick={() => setEnding(true)}>Delete library</button>}</div></>}
  </div>;
}

export function Dataset() {
  const { id = '' } = useParams(), [key] = useKey(), go = useNavigate();
  const [data, setData] = useState<Data | null>(null), [problem, setProblem] = useState(''), [ending, setEnding] = useState(false);
  const [pair, setPair] = useState<[number, number] | null>(null), [both, setBoth] = useState<{ before: Series; after: Series } | null>(null);
  useTitle(data?.name ?? 'Dataset');
  const read = useCallback(async () => {
    if (!key) return;
    try { const d = await library.dataset(key, id); setData(d); const last = d.versions.at(-1)?.number ?? 0; setPair(last > 1 ? [last - 1, last] : null); } catch (e) { setProblem(say(e)); }
  }, [key, id]);
  useEffect(() => { void read(); }, [read]);
  useEffect(() => {
    if (!pair || !key) { setBoth(null); return; }
    const stop = new AbortController(); setBoth(null);
    library.compare(key, id, pair[0], pair[1], stop.signal).then(setBoth, e => { if (!stop.signal.aborted) setProblem(say(e)); });
    return () => stop.abort();
  }, [pair, key, id]);
  const report = useMemo(() => both && data && compareSeries(both.before, both.after, data.kind), [both, data]);
  if (!key) return <div className="wrap page"><h1>Open your library first</h1><p>This dataset is private. <Link to="/library">Enter your library key</Link></p></div>;
  if (!data) return <div className="wrap page">{problem ? <><h1>This dataset could not be opened</h1><Problem>{problem}</Problem><Link to="/library">Back to your library</Link></> : <Waiting>Opening the dataset</Waiting>}</div>;
  const name = (n: number) => data.versions.find(v => v.number === n)!, choose = (at: 0 | 1, label: string) => (
    <label className="inline">{label} <select value={pair![at]} onChange={e => setPair(at ? [pair![0], +e.target.value] : [+e.target.value, pair![1]])}>{data.versions.map(v => <option key={v.number} value={v.number}>{v.label}, {day(v.receivedAt)}</option>)}</select></label>);
  return <div className="wrap page">
    <p className="crumb"><Link to="/library">Your library</Link></p><h1>{data.name}</h1>
    {problem && <Problem>{problem}</Problem>}
    {data.versions.length === 0 ? <p className="lead">Add the oldest file you have, then each later download in order.</p> : data.versions.length === 1 && <p className="lead">One version saved. Add a later download to see what changed.</p>}
    {pair && <div className="row controls">{choose(0, 'Compare')}{choose(1, 'with')}</div>}
    {pair && (report && both ? <ReportView key={pair.join()} report={report} before={both.before} after={both.after} names={[name(pair[0]).label, name(pair[1]).label]} /> : <Waiting>Comparing versions</Waiting>)}
    <AddVersion key={data.versions.length} data={data} apiKey={key} onSaved={() => { setProblem(''); void read(); }} />
    {data.versions.length > 0 && <><History data={data} apiKey={key} />
      <h2>Versions</h2><table className="rows"><thead><tr><th scope="col">Version</th><th scope="col">Received</th><th scope="col" className="num">Rows</th></tr></thead><tbody>{data.versions.map(v => <tr key={v.number}><th scope="row">{v.label}</th><td>{day(v.receivedAt)}</td><td className="num">{int(v.rows)}</td></tr>)}</tbody></table></>}
    <div className="row after">{ending ? <button type="button" className="button small danger" onClick={() => library.removeDataset(key, id).then(() => go('/library'), e => setProblem(say(e)))}>Delete this dataset for good</button> : <button type="button" className="button small" onClick={() => setEnding(true)}>Delete dataset</button>}</div>
  </div>;
}

function AddVersion({ data, apiKey, onSaved }: { data: Data; apiKey: string; onSaved: () => void }) {
  const [file, setFile] = useState<Loaded | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), today = new Date().toISOString().slice(0, 10);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!file) return; const f = new FormData(e.currentTarget); setBusy(true); setProblem('');
    try { const r = await library.addVersion(apiKey, data.id, file.series, String(f.get('label')).trim(), String(f.get('date'))); if (r.saved) onSaved(); else setProblem(`This file holds the same values as ${r.version.label}, so nothing was saved.`); }
    catch (x) { setProblem(say(x)); } finally { setBusy(false); }
  };
  return <form className="add" onSubmit={save}><h2>Add a version</h2><FileDrop tone="plain" label="File" hint="The dates and values are uploaded to your library" loaded={file} onLoad={setFile} onColumn={c => setFile(withColumn(file!, c))} />
    <div className="form-row"><label>Day you received it<input type="date" name="date" defaultValue={today} min={data.versions.at(-1)?.receivedAt} max={today} required /></label><label>Label (optional)<input name="label" maxLength={120} placeholder={`Version ${data.versions.length + 1}`} /></label><button className="button main" disabled={!file || busy}>{busy ? 'Saving' : 'Save version'}</button></div>
    {problem && <Problem>{problem}</Problem>}</form>;
}

function History({ data, apiKey }: { data: Data; apiKey: string }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof library.history>> | null>(null), [asked, setAsked] = useState(''), [problem, setProblem] = useState('');
  const look = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const date = String(new FormData(e.currentTarget).get('date')); setProblem(''); library.history(apiKey, data.id, date).then(r => { setRows(r); setAsked(date); }, x => setProblem(say(x))); };
  return <><form className="form-row" onSubmit={look}><h2>What was one value, version by version?</h2><label>Date in the data<input type="date" name="date" required /></label><button className="button">Look it up</button></form>{problem && <Problem>{problem}</Problem>}
    {rows && <table className="rows"><caption>{day(asked)}</caption><thead><tr><th scope="col">Version</th><th scope="col">Received</th><th scope="col" className="num">Value</th></tr></thead><tbody>{rows.map(r => <tr key={r.version}><th scope="row">{r.label}</th><td>{day(r.receivedAt)}</td><td className="num">{r.present ? amount(r.value) : 'No row for this date'}</td></tr>)}</tbody></table>}</>;
}
