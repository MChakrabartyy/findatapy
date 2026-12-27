import { Link } from 'react-router';
import accuracy from '../../../data/accuracy.json';
import study from '../../../data/filings-study.json';
import { day, int, useTitle } from '../ui.tsx';

const REPO = 'https://github.com/MChakrabartyy/findatapy/tree/printshift-app/printshift';

export function Scope() {
  useTitle('What it does and does not do');
  return <div className="wrap page prose">
    <h1>What Printshift does and does not do</h1>
    <h2>It does</h2>
    <ul>
      <li>Compare two versions of one dated series: a price, a reported figure or a share count.</li>
      <li>Find rows that changed, appeared, disappeared or went blank, with the line number in each file.</li>
      <li>Name likely dividends, splits, reverse splits, corrected values, slipped decimals and flipped signs.</li>
      <li>Show how the change moves the total gain, the volatility and a simple one-day reversal strategy.</li>
      <li>Show what {study.total.companies} US companies reported at any past date since about 2009, with a link to each filing.</li>
      <li>Keep up to 20 versions of a dataset, and tell you which one you held on a given day.</li>
    </ul>
    <h2>It does not</h2>
    <ul>
      <li>Supply stock prices. You bring your own price files.</li>
      <li>Say which version is right. An adjusted price and the price on the day are both correct for different questions.</li>
      <li>Confirm a cause. It works from the numbers, so it can say that a change fits a $0.57 dividend. It has not looked the dividend up.</li>
      <li>Explain a restatement. It shows the two filings, and the reason is in their text.</li>
      <li>Compare several columns at once, minute-by-minute data, or two rows with the same date.</li>
      <li>Read Excel files directly. Export them as CSV first.</li>
      <li>Give investment advice.</li>
    </ul>
    <p><Link to="/method">How the causes are found, and how often they are right</Link></p>
  </div>;
}

export function Method() {
  useTitle('Method and accuracy');
  const t = accuracy.total, k = accuracy.kinds, names = { dividend: 'Dividends', split: 'Splits', correction: 'Single corrected values', decimal: 'Slipped decimals' };
  return <div className="wrap page prose">
    <h1>How a cause is found, and how often it is right</h1>
    <h2>The idea</h2>
    <p>Divide each new price by the old price for the same day. If nothing changed, the answer is 1. A dividend or a split multiplies every earlier price by the same amount, so the answers form flat steps. Each step’s edge is a date and its height is a size.</p>
    <ul>
      <li><strong>Split.</strong> The height matches a common ratio, such as 1/4 for a 4-for-1 split.</li>
      <li><strong>Dividend.</strong> The height equals one minus the cash paid divided by the last close before it.</li>
      <li><strong>Correction.</strong> One day stands apart from the days on both sides.</li>
      <li><strong>Slipped decimal.</strong> One day is off by 10, 100 or 1,000 times.</li>
    </ul>
    <p>Files round their prices, so two rows on the same step rarely give exactly the same answer. Printshift works out how much rounding could explain and allows no more than that.</p>
    <p>Company figures need a different rule, because each filing restates only a few years. There, figures are grouped by the split ratio they share, wherever they sit.</p>
    <h2>What the labels mean</h2>
    <dl className="defs"><div><dt>Close fit</dt><dd>The size matches a split, a power of ten or a whole-cent dividend, with no room left for rounding.</dd></div>
      <div><dt>Possible</dt><dd>The pattern fits, but rounding leaves the size uncertain, or one changed value could have other reasons.</dd></div>
      <div><dt>Unexplained</dt><dd>The values changed and no pattern fits. Printshift says so and does not guess.</dd></div></dl>
    <h2>Accuracy on generated files</h2>
    <p>On {day(accuracy.run)}, {int(t.files)} price histories of {accuracy.days} days were generated with known changes hidden in them. A cause counted as found only if its kind, date and size were all right. The engine had not been tuned on these files.</p>
    <table className="rows"><thead><tr><th scope="col">Hidden change</th><th scope="col" className="num">Hidden</th><th scope="col" className="num">Found</th></tr></thead><tbody>
      {(Object.keys(names) as (keyof typeof names)[]).map(n => <tr key={n}><th scope="row">{names[n]}</th><td className="num">{int(k[n].planted)}</td><td className="num">{int(k[n].found)}</td></tr>)}
      <tr><th scope="row">All</th><td className="num">{int(t.planted)}</td><td className="num">{int(t.found)}</td></tr></tbody></table>
    <p>It named {t.wrong === 0 ? 'no causes' : `${int(t.wrong)} causes`} that were not there. A 20,000-row file took about {accuracy.medianMsFor20000Rows} milliseconds to compare.</p>
    <p>Real files are messier than generated ones. These contain only the four kinds of change above, with at most one on any day, so expect lower accuracy on data with several problems at once.</p>
    <h2>Checks on real data</h2>
    <p>In the Apple file on the home page, {accuracy.apple.changed} of {accuracy.apple.matched} prices differ. Printshift finds {accuracy.apple.dividends} dividends, and their dates and amounts match Apple’s published dividend history.</p>
    <p>On {int(study.total.figures)} yearly figures from {study.total.companies} companies, {int(study.total.changed)} changed. Those causes have not been checked by hand against each filing. <Link to="/companies">See the results</Link></p>
    <h2>Where it came from</h2>
    <p>Printshift grew out of a data comparison function written for a fork of <a href="https://github.com/cuemacro/findatapy">findatapy</a>, an open source market data library by Cuemacro. The two agree on every changed value in 100 generated files. <a href={REPO}>Read the source</a></p>
  </div>;
}

export function Privacy() {
  useTitle('Privacy');
  return <div className="wrap page prose"><h1>Privacy</h1>
    <h2>Files you compare</h2><p>They are read in your browser and are not sent anywhere.</p>
    <h2>Reports you share</h2><p>Sharing uploads the dates, values and file names from both versions. Anyone with the link can read them. They stop being available after 90 days, or as soon as you delete the report from the browser that shared it.</p>
    <h2>Your library</h2><p>Dataset names, version labels and the values you save are stored until you delete them. The server keeps a scrambled form of your key and cannot recover a lost one.</p>
    <h2>Visitors</h2><p>There are no cookies, ads or trackers. To enforce daily limits, the server stores a scrambled form of your network address with a count, and deletes it when the next day’s first visitor arrives. The hosting company handles your network address to deliver the page.</p>
    <h2>This browser</h2><p>Your library key and the delete codes for reports you shared are saved in this browser’s storage. “Close on this browser” removes the key.</p>
    <h2>Outside services</h2><p>When you open a company, Printshift’s server asks the SEC for its filings. The SEC does not see you until you follow a link to a filing.</p></div>;
}

export function Terms() {
  useTitle('Terms');
  return <div className="wrap page prose"><h1>Terms</h1>
    <p>Printshift is free, and comes without any warranty. Causes are inferred from numbers and can be wrong. Check anything important against the original source, and do not treat a report as investment advice.</p>
    <p>Only upload data you have the right to share. Many price providers do not allow their data to be passed on, so check your licence before you share a report.</p>
    <p>The daily limits keep the service free for everyone. Please do not try to get around them. Access may be limited for anyone who does, and the service may change or stop. Keep your own copy of files that matter.</p>
    <p>Company figures come from the SEC’s public data. Printshift is not connected to the SEC or to any company shown.</p>
    <p>The code is open source under the Apache 2.0 licence. <a href={REPO}>Read the source</a></p></div>;
}

export function Changelog() {
  useTitle('Changelog');
  return <div className="wrap page prose"><h1>Changelog</h1>
    <h2>1.0, December 2026</h2><ul>
      <li>Compare two files in the browser, with likely causes and their effect on returns.</li>
      <li>Reported history for {study.total.companies} US companies, from SEC filings.</li>
      <li>Shared reports, a private library of versions, an API and an MCP server.</li>
      <li>Fixed: a slipped decimal went unexplained when an earlier 10-for-1 split had the same size.</li>
      <li>Fixed: files with thousands of separate steps could produce a report too large to open.</li></ul></div>;
}

export function Missing() {
  useTitle('Page not found');
  return <div className="wrap page"><h1>There is no page here</h1><p>The address may be mistyped. <Link to="/">Go to the home page</Link> or <Link to="/compare">compare two files</Link>.</p></div>;
}
