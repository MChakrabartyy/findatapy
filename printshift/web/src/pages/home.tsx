import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import study from '../../../data/filings-study.json';
import { VersionChart } from '../chart.tsx';
import { appleAfter, appleBefore, appleReport, verizon } from '../examples.ts';
import { Causes, Effects } from '../report.tsx';
import { FileDrop, int, useTitle, withColumn, type Loaded } from '../ui.tsx';

const NAMES: [string, string] = ['Price on the day', 'Adjusted price'];

export function Home() {
  useTitle('Printshift');
  const [chosen, setChosen] = useState<string | null>(null), [older, setOlder] = useState<Loaded | null>(null), [newer, setNewer] = useState<Loaded | null>(null);
  const go = useNavigate(), cause = appleReport.causes.find(c => c.id === chosen) ?? null;
  return <>
    <section className="wrap hero">
      <h1>On February 17, 2015, Apple closed at <span className="old-text">$127.83</span>. Two years later, a price file gave <span className="new-text">$122.91</span> for the same day.</h1>
      <div className="hero-side">
        <p>Price files get rewritten after you download them. Printshift compares two versions, shows which numbers moved, and names the likely cause.</p>
        <p className="row"><Link className="button main" to="/compare">Compare two files</Link><Link className="button" to="/companies">Look up a company</Link></p>
      </div>
    </section>
    <section className="wrap">
      <VersionChart before={appleBefore.series} after={appleAfter.series} kind="price" cause={cause} names={NAMES} unit="USD/shares" height={320} />
      <div className="report-body">
        <div>
          <h2>{int(appleReport.changed)} of {int(appleReport.matched)} prices differ. Eight dividends explain them all.</h2>
          <p className="note">Each dividend lowers every earlier price a little. Choose one to see which prices it moved.</p>
          <Causes causes={appleReport.causes} chosen={chosen} onChoose={setChosen} first={4} />
        </div>
        <div><Effects effects={appleReport.effects} names={NAMES} />
          <p className="note">Same stock, same two years. A strategy test run on one version will not match a test run on the other.</p></div>
      </div>
    </section>
    <section className="band"><div className="wrap">
      <h2>Check your own files</h2>
      <p>They are read in your browser and are not uploaded.</p>
      <div className="drops">
        <FileDrop tone="old" label="Older version" hint="The CSV you saved first" loaded={older} onLoad={setOlder} onColumn={c => setOlder(withColumn(older!, c))} />
        <FileDrop tone="new" label="Newer version" hint="The same data, downloaded later" loaded={newer} onLoad={setNewer} onColumn={c => setNewer(withColumn(newer!, c))} />
      </div>
      <button type="button" className="button main" disabled={!older || !newer} onClick={() => go('/compare', { state: { older, newer } })}>Compare them</button>
    </div></section>
    <section className="wrap two">
      <div>
        <h2>Companies rewrite their own history too</h2>
        <p>Verizon’s 2008 net income appears as a $6.4 billion profit in one annual report. A year later, the next report shows a $2.2 billion loss for the same year.</p>
        <p>Across {study.total.companies} large US companies, {int(study.total.changed)} of {int(study.total.figures)} yearly figures changed after they were first reported. Every company had at least one.</p>
        <p className="row"><Link to="/companies/VZ/net-income">Open Verizon</Link><Link to="/companies">See all {study.total.companies} companies</Link></p>
      </div>
      <VersionChart before={verizon.before} after={verizon.after} kind="figure" names={['First reported', 'Latest filing']} unit="USD" height={300} />
    </section>
    <section className="wrap uses">
      <h2>Where to use it</h2>
      <dl>
        <div><dt><Link to="/library">Keep every version</Link></dt><dd>Save each download to a dataset and ask what a price was on the day you used it.</dd></div>
        <div><dt><Link to="/developers">Call it from code</Link></dt><dd>Send two files to the API before a backtest runs, and stop if the past has moved.</dd></div>
        <div><dt><Link to="/developers#mcp">Ask an assistant</Link></dt><dd>Connect the MCP server and ask Claude why a company’s earnings changed.</dd></div>
      </dl>
    </section>
  </>;
}
