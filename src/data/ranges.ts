import { columnNumber } from './headers';

/** Rows and columns from 0, the last ones not included. */
export interface Place { name: string; left: number; right: number; top: number; bottom: number }

/** As far as a range goes that has no last column. */
export const WIDEST = columnNumber('ZZ');

/** A range such as 'Tracking'!A3:F9. Without an end it goes on to column ZZ, or to the last row. Null when it isn't one. */
export function parseRange(range: string): Place | null {
  const [, name, c0, r0, colon, c1, r1] = range.match(/^'((?:[^']|'')*)'!([A-Z]*)(\d*)(:?)([A-Z]*)(\d*)$/) ?? [];
  if (name == null) return null;
  const left = c0 ? columnNumber(c0) - 1 : 0;
  const top = r0 ? Number(r0) - 1 : 0;
  return { name: name.replace(/''/g, "'"), left, top, right: !colon ? left + 1 : c1 ? columnNumber(c1) : WIDEST, bottom: !colon ? top + 1 : r1 ? Number(r1) : Infinity };
}
