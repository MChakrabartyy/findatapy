import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareSeries } from '../src/engine/compare.ts';
import { ParseError, parseCsv, readTable, guessColumns, toSeries } from '../src/engine/parse.ts';
import { businessDays, random, scenario, series, walk } from './synthetic.ts';

const apple = readTable(readFileSync(new URL('../data/apple.csv', import.meta.url), 'utf8'));
const close = toSeries(apple, { valueColumn: 'close' }), adjusted = toSeries(apple, { valueColumn: 'adjusted' });
const prices = walk(random(3), 200);

describe('real Apple file', () => {
  it('reduces 500 differences to the eight dividends Apple paid', () => {
    const r = compareSeries(close, adjusted);
    expect([r.matched, r.changed, r.explained]).toEqual([506, 500, 500]);
    // Ex-dates and amounts as published in Apple's dividend history.
    expect(r.causes.map(c => [c.to, c.amount!.toFixed(2), c.certainty])).toEqual([
      ['2017-02-09', '0.57', 'strong'], ['2016-11-03', '0.57', 'strong'], ['2016-08-04', '0.57', 'strong'], ['2016-05-05', '0.57', 'strong'],
      ['2016-02-04', '0.52', 'strong'], ['2015-11-05', '0.52', 'strong'], ['2015-08-06', '0.52', 'strong'], ['2015-05-07', '0.52', 'strong']]);
    expect(r.headline).toBe('500 values differ. Eight dividends explain them.');
  });
  it('finds the same dividends when the versions are swapped', () => {
    expect(compareSeries(adjusted, close).causes.map(c => c.amount!.toFixed(2))).toEqual(['0.57', '0.57', '0.57', '0.57', '0.52', '0.52', '0.52', '0.52']);
  });
});

describe('causes', () => {
  const before = series('a', prices);
  const kinds = (values: (number | null)[], places = 2) => compareSeries(before, series('b', values, places)).causes.map(c => c.kind);
  it('says so when nothing changed', () => {
    const r = compareSeries(before, series('b', prices));
    expect([r.changes.length, r.causes.length, r.headline]).toEqual([0, 0, 'All 200 values match.']);
  });
  it('names a split and the share ratio', () => {
    const r = compareSeries(before, series('b', prices.map((v, i) => (i < 90 ? v / 4 : v)), 4));
    expect(r.causes).toHaveLength(1);
    expect(r.causes[0]).toMatchObject({ kind: 'split', ratio: [4, 1], rows: 90, certainty: 'strong' });
  });
  it('names a reverse split', () => {
    expect(compareSeries(before, series('b', prices.map((v, i) => (i < 90 ? v * 10 : v)))).causes[0]).toMatchObject({ kind: 'split', ratio: [1, 10] });
  });
  it('recognises a split after the end of the file', () => {
    expect(compareSeries(before, series('b', prices.map(v => v / 2), 4)).causes[0]).toMatchObject({ kind: 'split', ratio: [2, 1], rows: 200 });
  });
  it('keeps a dividend on the last day of the file', () => {
    expect(kinds(prices.map((v, i) => (i < 199 ? v * 0.99 : v)), 6)).toEqual(['dividend']);
  });
  it('separates one corrected price from an adjustment', () => {
    const r = compareSeries(before, series('b', prices.map((v, i) => (i === 50 ? v * 1.05 : i < 120 ? v * 0.995 : v)), 6));
    expect(r.causes.map(c => c.kind).sort()).toEqual(['correction', 'dividend']);
    expect(r.causes.find(c => c.kind === 'correction')!.from).toBe(before.rows[50]!.date);
  });
  it('spots a slipped decimal and a flipped sign', () => {
    expect(kinds(prices.map((v, i) => (i === 50 ? v / 100 : v)), 4)).toEqual(['decimal']);
    expect(kinds(prices.map((v, i) => (i === 50 ? -v : v)))).toEqual(['sign']);
  });
  it('finds a slipped decimal that has the same size as an earlier split', () => {
    const old = series('a', prices.map((v, i) => (i === 150 ? v * 10 : v))), now = series('b', prices.map((v, i) => (i < 60 ? v / 10 : v)), 4);
    expect(compareSeries(old, now).causes.map(c => [c.kind, c.rows])).toEqual([['decimal', 1], ['split', 60]]);
  });
  it('treats a corrected latest price as a correction', () => {
    expect(kinds(prices.map((v, i) => (i === 199 ? v * 1.01 : v)), 4)).toEqual(['correction']);
  });
  it('admits when values moved for no shared reason', () => {
    const next = random(9), r = compareSeries(before, series('b', prices.map(v => v * (1 + (next() - 0.5) * 0.04))));
    expect(r.causes.map(c => [c.kind, c.certainty])).toEqual([['restated', 'unknown']]);
    expect(r.explained).toBe(0);
    expect(r.headline).toMatch(/No single cause fits\.$/);
  });
  it('never calls a change in reported figures a dividend', () => {
    const dates = ['2018-12-31', '2019-12-31', '2020-12-31', '2021-12-31', '2022-12-31'];
    const r = compareSeries(series('a', [100, 110, 120, 130, 140], 0, dates), series('b', [95, 104.5, 114, 130, 140], 1, dates), 'figure');
    expect(r.causes.map(c => c.kind)).toEqual(['rescale']);
    expect(r.explained).toBe(0);
  });
  it('explains a split that only the newest figures reflect', () => {
    const dates = ['2015', '2016', '2017', '2018', '2019'].map(y => `${y}-09-30`);
    const r = compareSeries(series('a', [9.22, 8.31, 9.21, 11.91, 11.89], 2, dates), series('b', [9.22, 8.31, 9.21, 2.98, 2.97], 2, dates), 'figure');
    expect(r.causes).toMatchObject([{ kind: 'split', ratio: [4, 1], rows: 2 }]);
  });
  it('separates two splits and a restatement in one set of figures', () => {
    const dates = ['2008', '2009', '2012', '2013', '2014', '2018', '2019', '2020'].map(y => `${y}-09-30`);
    const r = compareSeries(series('a', [5.36, 6.29, 44.15, 39.75, 6.45, 11.91, 11.89, 3.28], 2, dates), series('b', [6.78, 9.08, 6.31, 5.68, 6.45, 2.98, 2.97, 3.28], 2, dates), 'figure');
    expect(r.causes.map(c => [c.kind, c.ratio?.join(':'), c.rows]).sort()).toEqual([['restated', undefined, 2], ['split', '4:1', 2], ['split', '7:1', 2]]);
    expect([r.changed, r.explained]).toEqual([6, 4]);
  });
  it('names a split from the share count too', () => {
    const dates = ['2022-01-31', '2023-01-31', '2024-01-31'];
    const r = compareSeries(series('a', [2805, 2734, 2704], 0, dates), series('b', [8415, 8202, 8112], 0, dates), 'shares');
    expect(r.causes).toMatchObject([{ kind: 'split', ratio: [3, 1], title: '3-for-1 split', rows: 3 }]);
  });
  it('reports blanks, additions and removals, including rows that are blank', () => {
    const dates = businessDays(6);
    const r = compareSeries(series('a', [null, 5, 6, 7, null], 0, dates.slice(0, 5)), series('b', [4, null, 6, 7, null], 0, [...dates.slice(0, 4), dates[5]!]));
    expect(r.causes.map(c => c.kind).sort()).toEqual(['added', 'blanked', 'filled', 'removed']);
    expect([r.added, r.removed, r.changed, r.explained]).toEqual([1, 1, 2, 4]);
  });
  it('handles versions with no dates in common', () => {
    expect(compareSeries(series('a', [1, 2], 0, ['2020-01-01', '2020-01-02']), series('b', [1, 2], 0, ['2021-01-01', '2021-01-02'])).headline).toBe('These versions share no dates.');
  });
  it('gives every change at least one cause across random histories', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const { before: b, after: a } = scenario(seed), r = compareSeries(b, a);
      expect(r.changes.filter(c => !c.causes.length), `seed ${seed}`).toEqual([]);
      expect(r.explained).toBeLessThanOrEqual(r.changes.length);
    }
  });
});

describe('reading files', () => {
  it('sorts rows, keeps source lines and prefers the plain close', () => {
    const s = parseCsv('Date,Open,Adj Close,Close\n2024-01-03,1,2,3.50\n2024-01-02,4,5,6\n');
    expect(s.column).toBe('Close');
    expect(s.rows).toEqual([{ date: '2024-01-02', value: 6, line: 3, places: 0 }, { date: '2024-01-03', value: 3.5, line: 2, places: 2 }]);
  });
  it('reads semicolons, quotes, currency, thousands and brackets', () => {
    expect(parseCsv('date;price\n2024-01-02;"$1,234.50"\n2024-01-03;(7)\n2024-01-04;n/a').rows.map(r => r.value)).toEqual([1234.5, -7, null]);
  });
  it('works out day-first dates from the file', () => {
    expect(parseCsv('date,v\n05/04/2016,1\n13/05/2016,2').rows.map(r => r.date)).toEqual(['2016-04-05', '2016-05-13']);
    expect(parseCsv('date,v\n05/04/2016,1').rows[0]!.date).toBe('2016-05-04');
  });
  it.each([
    ['date,v\n2024-01-02,1\n2024-01-02,2', /appears twice, on lines 2 and 3/],
    ['date,v\n2024-01-02,1\n2024-02-31,2', /Line 3.*not a date|No date column/],
    ['date,v\n2024-01-02,1\n2024-01-03,abc', /not a number|No column of numbers/],
    ['date,v', /header row and at least one row/],
    ['2024,1\n2025,2', /name the columns/],
    ['date,v\n13/05/2016,1\n05/13/2016,2', /day first/],
    ['date,v\n2024-01-02,"1', /never closed/],
  ])('refuses a broken file: %j', (text, message) => {
    expect(() => parseCsv(text)).toThrow(ParseError);
    expect(() => parseCsv(text)).toThrow(message);
  });
  it('enforces the row limit', () => expect(() => parseCsv('date,v\n2024-01-02,1\n2024-01-03,1', { maxRows: 1 })).toThrow(/limit here is 1/));
  it('lists the number columns', () => expect(guessColumns(apple)).toEqual({ date: 'date', values: ['close', 'adjusted'] }));
});
