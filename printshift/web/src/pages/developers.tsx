import { ENDPOINTS } from '../../../src/server/endpoints.ts';
import { DAILY } from '../../../src/server/limits.ts';
import { Code, int, useTitle } from '../ui.tsx';

export const TOOLS: [name: string, does: string, key?: boolean][] = [
  ['compare_versions', 'Compares two CSV files and explains the differences'],
  ['get_report', 'Opens a report someone shared'],
  ['list_companies', 'Lists the companies and figures covered'],
  ['company_figures_as_of', 'Gives a company’s figures as they stood on a past date'],
  ['compare_company_filings', 'Shows what changed in a company’s reported history'],
  ['company_period_history', 'Gives every value reported for one year or quarter'],
  ['list_datasets', 'Lists the datasets in your library', true],
  ['compare_dataset_versions', 'Compares two versions you saved', true],
  ['add_dataset_version', 'Saves a new version', true],
];

export function Developers() {
  useTitle('API and MCP');
  const at = location.origin;
  return <div className="wrap page">
    <h1>Use it from code or from an assistant</h1>
    <p className="lead">The API and the MCP server give the same answers as this site. Both are free and need no account. Your library key is only needed for your saved datasets.</p>
    <h2>Check a file before you trust it</h2>
    <p>This stops a backtest when any price before today has moved.</p>
    <Code label="Python">{`import requests

with open("prices_january.csv") as old, open("prices_today.csv") as new:
    body = {"before": {"csv": old.read()}, "after": {"csv": new.read()}}

r = requests.post("${at}/v1/comparisons?save=false", json=body, timeout=30)
r.raise_for_status()
report = r.json()["report"]

if report["changed"]:
    raise SystemExit(report["headline"])`}</Code>
    <Code label="What Apple’s earnings said at the end of 2009">{`curl "${at}/v1/companies/AAPL/diluted-eps?as_of=2009-12-31"`}</Code>
    <h2 id="mcp">MCP server</h2>
    <p>Add this address to Claude, or to any assistant that supports remote MCP servers over HTTP.</p>
    <Code label="Address">{`${at}/mcp`}</Code>
    <Code label="Claude Code, with your library">{`claude mcp add --transport http printshift ${at}/mcp \\
  --header "Authorization: Bearer YOUR_LIBRARY_KEY"`}</Code>
    <p>Then ask something like “Why did Verizon’s 2008 net income change between filings?”</p>
    <div className="scroll" tabIndex={0} role="group" aria-label="MCP tools"><table className="rows"><thead><tr><th scope="col">Tool</th><th scope="col">What it does</th><th scope="col">Library key</th></tr></thead><tbody>{TOOLS.map(([name, does, key]) => <tr key={name}><th scope="row"><code>{name}</code></th><td>{does}</td><td>{key ? 'Needed' : 'No'}</td></tr>)}</tbody></table></div>
    <h2>Endpoints</h2>
    <p>The full description, with every field, is at <a href="/v1/openapi.json">/v1/openapi.json</a>.</p>
    <div className="scroll" tabIndex={0} role="group" aria-label="API endpoints"><table className="rows"><thead><tr><th scope="col">Request</th><th scope="col">What it does</th><th scope="col">Key</th></tr></thead><tbody>{ENDPOINTS.map(([m, path, does, x]) => <tr key={m + path}><th scope="row"><code>{m.toUpperCase()} {path}</code></th><td>{does}</td><td>{x?.key === 'workspace' ? 'Library key' : x?.key ? 'Delete token' : 'No'}</td></tr>)}</tbody></table></div>
    <h2>Limits</h2>
    <p>Each visitor can make 60 requests a minute and {int(DAILY.work.each)} a day, and save {DAILY.save.each} reports or versions a day. A file can have 20,000 rows and 5 MB. Past a limit you get status 429 with a message that says when to try again. If everyone together reaches the day’s total, the server answers 503 until midnight UTC. Comparing files on this site still works then, because it happens in your browser.</p>
    <p>Browsers on other websites cannot call the API. Call it from a server or a script.</p>
  </div>;
}
