import appleCsv from '../../data/apple.csv?raw';
import verizonJson from '../../data/verizon.json';
import { compareSeries } from '../../src/engine/compare.ts';
import type { CompanyComparison } from './api.ts';
import { load } from './ui.tsx';

export const appleBefore = load('Apple, closing price', appleCsv, 'close');
export const appleAfter = load('Apple, adjusted price', appleCsv, 'adjusted');
export const appleReport = compareSeries(appleBefore.series, appleAfter.series);
export const verizon = verizonJson as unknown as Pick<CompanyComparison, 'report' | 'before' | 'after' | 'sources'>;
