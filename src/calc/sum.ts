import type { Cell } from '../data/database';
import { isIsoDate, isoToSerial } from '../data/dates';

// What the sums that take over from the sheet's formulas share (sheetSums.ts,
// foodScores.ts). A cell is '' when it's blank, and a day is its number in the sheet.

/** The cells under one heading that are worked out. */
export interface Sum {
  tab: string;
  /** Its heading, or the label in front of it. */
  name: string;
  column: number;
  rows: number[];
  /** What a row's cell should hold, going by what the others hold now. */
  work: (row: number) => Cell;
  /** What the sheet's formula gives where that makes no sense, such as all of your weight as fat. It counts as the same. */
  literal?: (row: number) => Cell;
  /** The day a row is about. */
  dayOf?: (row: number) => number | null;
}

export const number = (v: Cell | undefined): number | null => (typeof v === 'number' ? v : null);
export const text = (v: Cell | undefined) => String(v ?? '').trim();
export const same = (v: Cell | undefined, heading: string) => text(v).toLowerCase().replace(/\s+/g, ' ') === heading.toLowerCase();
export const dayIn = (v: Cell | undefined): number | null => (typeof v === 'number' && v > 20_000 && v < 80_000 ? Math.floor(v) : isIsoDate(v) ? isoToSerial(v as string) : null);

export const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const known = (xs: (number | null)[]) => xs.filter((x): x is number => x != null);

/** Rounds as the sheet does: halves away from zero, and 1.005 is a half although a computer holds a little less. */
export function rounded(x: number, places: number): number {
  const by = 10 ** places;
  return (Math.sign(x) * Math.round(Number((Math.abs(x) * by).toPrecision(13)))) / by;
}
