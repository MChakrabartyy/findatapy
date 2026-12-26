/** One dated value and the line of the file it came from. */
export interface Row { date: string; value: number | null; line: number; places: number }
export interface Series { name: string; column: string; rows: Row[] }

/** Prices can carry dividends. Reported figures cannot, and share counts grow where per-share figures shrink. */
export type SeriesKind = 'price' | 'figure' | 'shares';

export type CauseKind =
  | 'dividend' | 'split' | 'scale' | 'rescale'
  | 'correction' | 'decimal' | 'sign' | 'restated'
  | 'filled' | 'blanked' | 'added' | 'removed';

/** How far the numbers support the named cause. Nothing here is certain. */
export type Certainty = 'strong' | 'possible' | 'unknown';

export interface Cause {
  id: string;
  kind: CauseKind;
  certainty: Certainty;
  title: string;
  detail: string;
  from: string;
  to: string;
  rows: number;
  /** Dividend cash, in the units of the unadjusted file. */
  amount?: number;
  ratio?: [number, number];
  factor?: number;
}

export interface Change { date: string; before: Row | null; after: Row | null; causes: string[] }

export interface Effect { label: string; before: number | null; after: number | null; format: 'percent' | 'number' }

export interface Report {
  kind: SeriesKind;
  before: { name: string; column: string; rows: number };
  after: { name: string; column: string; rows: number };
  matched: number;
  changed: number;
  added: number;
  removed: number;
  /** Changed, added or removed rows that at least one supported cause accounts for. */
  explained: number;
  headline: string;
  causes: Cause[];
  changes: Change[];
  effects: Effect[];
}
