import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { compareSeries } from '../engine/compare.ts';
import { ParseError } from '../engine/parse.ts';
import type { Change, Report } from '../engine/types.ts';
import { bearer, checkFigures, seriesFrom, summary } from './app.ts';
import { COMPANIES, MEASURES } from './companies.ts';
import { ApiError } from './errors.ts';
import { compareFilings, figuresAt, periodHistory, type Filings } from './filings.ts';
import * as shape from './schemas.ts';
import type { Store } from './store.ts';

const SHOWN = 25;
/** Assistants get the causes in full and a sample of rows, so a long file does not fill their memory. */
const brief = (report: Report, changes: Change[] = report.changes) => ({ ...summary(report), first_changes: changes.slice(0, SHOWN), changes_total: changes.length });

const answer = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
async function reply(work: () => unknown) {
  try { return answer(await work()); }
  catch (error) {
    if (error instanceof ApiError || error instanceof ParseError) return { ...answer({ error: error.message }), isError: true };
    console.error(error);
    return { ...answer({ error: 'Something went wrong on our side.' }), isError: true };
  }
}

const reads = { readOnlyHint: true, openWorldHint: false }, looksUp = { readOnlyHint: true, openWorldHint: true };
const company = {
  ticker: z.string().max(12).describe('For example AAPL. See list_companies'),
  measure: z.enum(Object.keys(MEASURES) as [string, ...string[]]),
  period: shape.period,
};

export function mcpHandler(store: Store, filings: Filings, who: (request: Request) => string) {
  return createMcpHandler(({ requestInfo }) => {
    const server = new McpServer({ name: 'printshift', version: '1.0.0' }, {
      instructions: 'Printshift compares two versions of the same dated data and groups the differences into likely causes. Causes are inferred from the numbers. Say "possible" when a cause has certainty "possible", and never call an inferred cause confirmed.',
    });
    const me = () => store.workspace(requestInfo ? bearer(requestInfo) : null);

    server.registerTool('compare_versions', {
      title: 'Compare two versions', annotations: reads,
      description: 'Compare two CSV versions of the same dated series. Returns what changed, the likely causes such as dividends, splits and corrected prices, and the effect on returns. Nothing is saved.',
      inputSchema: shape.comparison,
    }, ({ before, after, kind }) => reply(() => {
      const b = seriesFrom(before, 'before.csv'), a = seriesFrom(after, 'after.csv');
      checkFigures(kind, b, a);
      return brief(compareSeries(b, a, kind));
    }));

    server.registerTool('get_report', {
      title: 'Open a shared report', annotations: reads,
      description: 'Open a report saved on Printshift by its id. Give a date to see what happened to that one row.',
      inputSchema: z.object({ report_id: z.string().max(40), date: shape.date.optional() }),
    }, ({ report_id, date }) => reply(() => {
      const x = store.comparison(report_id), report = compareSeries(x.before, x.after, x.kind);
      return brief(report, date ? report.changes.filter(c => c.date === date) : report.changes);
    }));

    server.registerTool('list_companies', {
      title: 'List companies', annotations: reads, inputSchema: z.object({}),
      description: 'List the companies and measures available from SEC filings.',
    }, () => reply(() => ({
      companies: Object.entries(COMPANIES).map(([ticker, { name }]) => `${ticker} ${name}`),
      measures: Object.entries(MEASURES).map(([id, { name, unit }]) => ({ id, name, unit })),
    })));

    server.registerTool('company_figures_as_of', {
      title: 'Company figures on a date', annotations: looksUp,
      description: 'What a company\'s filings said on a past date, before later restatements and splits. Use it to avoid hindsight in a backtest. Each figure links to its filing.',
      inputSchema: z.object({ ...company, as_of: shape.moment.default('latest') }),
    }, ({ ticker, measure, period, as_of }) => reply(async () => {
      const facts = await filings.facts(ticker, measure);
      return { company: facts.company, measure: facts.measure.name, unit: facts.measure.unit, as_of, source_out_of_date: facts.stale, figures: [...figuresAt(facts, period, as_of).sources.values()] };
    }));

    server.registerTool('compare_company_filings', {
      title: 'Compare company filings', annotations: looksUp,
      description: 'What changed in a company\'s reported history between two dates, or from first reported to latest, and the likely causes.',
      inputSchema: z.object({ ...company, from: shape.moment.default('first'), to: shape.moment.default('latest') }),
    }, ({ ticker, measure, period, from, to }) => reply(async () => {
      const facts = await filings.facts(ticker, measure), x = compareFilings(facts, period, from, to), report = brief(x.report);
      return { company: facts.company, measure: facts.measure.name, unit: facts.measure.unit, from, to, ...report, sources: report.first_changes.map(c => x.sources[c.date]) };
    }));

    server.registerTool('company_period_history', {
      title: 'History of one period', annotations: looksUp,
      description: 'Every different value a company has reported for one period, with the filing that stated it.',
      inputSchema: z.object({ ...company, period_end: shape.date }),
    }, ({ ticker, measure, period, period_end }) => reply(async () => ({ history: periodHistory(await filings.facts(ticker, measure), period, period_end) })));

    server.registerTool('list_datasets', {
      title: 'List my datasets', annotations: reads, inputSchema: z.object({}),
      description: 'List the datasets and versions in your Printshift workspace. Needs a workspace key.',
    }, () => reply(async () => ({ datasets: store.datasets(await me()) })));

    server.registerTool('compare_dataset_versions', {
      title: 'Compare saved versions', annotations: reads,
      description: 'Compare two saved versions of one of your datasets. Compares the newest two when no numbers are given. Needs a workspace key.',
      inputSchema: z.object({ dataset_id: z.string().max(40), from: shape.positive.optional(), to: shape.positive.optional() }),
    }, ({ dataset_id, from, to }) => reply(async () => {
      const x = store.compareVersions(await me(), dataset_id, from, to);
      return { from: x.from, to: x.to, ...brief(x.report) };
    }));

    server.registerTool('add_dataset_version', {
      title: 'Save a version', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      description: 'Save a new version of one of your datasets. An exact copy of the newest version is not saved again. Needs a workspace key.',
      inputSchema: shape.version.extend({ dataset_id: z.string().max(40) }),
    }, ({ dataset_id, ...input }) => reply(async () => {
      const workspace = await me(), series = seriesFrom(input, 'version');
      checkFigures(store.dataset(workspace, dataset_id).kind, series);
      await store.spend(requestInfo ? who(requestInfo) : 'unknown', 'save');
      return store.addVersion(workspace, dataset_id, series, input.label, input.received_at);
    }));

    return server;
  });
}
