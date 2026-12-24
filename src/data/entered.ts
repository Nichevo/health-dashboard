// Whether the app makes the same of what is entered as the sheet does.
//
// Once your own database leads, the app has to do that itself (typed.ts). So
// with every save it already holds what it would have stored against what the
// sheet made of it. ownCheck.ts tells how that goes.

import type { DeviceFound } from '../../server/database';
import type { Cell } from './database';
import { columnLetter, columnNumber } from './headers';
import type { Format } from './tables';
import { WHEN, asStored } from './typed';

/** How a cell shows what is entered this way: the sheet does that by itself in a cell without a format. */
export function formatOf(v: unknown): Format | undefined {
  if (typeof v !== 'string' || typeof asStored(v) !== 'number') return undefined;
  const t = v.trim();
  const [, date, time] = WHEN.exec(t) ?? [];
  return t.endsWith('%') ? 'PERCENT' : date && time ? 'DATE_TIME' : date ? 'DATE' : time ? 'TIME' : undefined;
}

/** The same, but for what a computer loses in the last digits. */
export const sameValue = (a: Cell, b: Cell) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)));

const KEY = 'hd.entered';
const EXAMPLES = 5;
type Entered = DeviceFound['entered'];

/** How it went on this device so far. */
export function enteredSoFar(): Entered {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Entered | null;
    if (kept) return kept;
  } catch { /* storage unavailable */ }
  return { cells: 0, other: 0, examples: [] };
}

/** Forgets it, for signing out: the examples are yours. */
export const forgetEntered = () => { try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

/** Counts what was just saved. `range` is where it starts, and `now` what the sheet says those cells hold after it. */
export function noteEntered(range: string, entered: unknown[][], now: unknown[][]): void {
  const [, name, letters, row] = range.match(/^'?(.*?)'?!([A-Z]+)(\d+)/) ?? [];
  if (!row) return;
  const so = enteredSoFar();
  const short = (v: unknown): Cell => (typeof v === 'number' || typeof v === 'boolean' ? v : String(v ?? '').slice(0, 100));
  entered.forEach((line, r) => line.forEach((v, c) => {
    // null leaves a cell as it is.
    if (v == null) return;
    so.cells++;
    const [sheet, app] = [(now[r]?.[c] ?? '') as Cell, asStored(v)];
    if (sameValue(sheet, app)) return;
    so.other++;
    const cell = `${name.replace(/''/g, "'")} ${columnLetter(columnNumber(letters) - 1 + c)}${Number(row) + r}`;
    so.examples = [...so.examples.filter((e) => e.cell !== cell), { cell, typed: short(v), sheet: short(sheet), app: short(app) }].slice(-EXAMPLES);
  }));
  try { localStorage.setItem(KEY, JSON.stringify(so)); } catch { /* storage unavailable */ }
}
