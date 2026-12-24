// What a cell holds once something has been entered in it.
//
// The app gives the sheet what you would type yourself: "2026-12-24", "07:30",
// "21.4%". The sheet makes numbers of that. Once your own database leads, the
// app has to do it, so with every save it already holds what it would have
// stored against what the sheet made of it. ownCheck.ts tells how that goes.

import type { DeviceFound } from '../../server/database';
import type { Cell } from './database';
import { isoToSerial, serialToIso } from './dates';
import { columnLetter, columnNumber } from './headers';
import type { Format } from './tables';

const NUMBER = /^[+-]?((\d+|\d{1,3}(,\d{3})+)(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;
const WHEN = /^(\d{4}-\d{2}-\d{2})?(?:(?:^| )(\d{1,2}):([0-5]\d)(?::([0-5]\d))?)?$/;

/** What the app would store when this is entered. An apostrophe in front keeps it as text. */
export function asStored(v: unknown): Cell {
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v !== 'string') return '';
  if (v.startsWith("'")) return v.slice(1);
  const t = v.trim();
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (NUMBER.test(t)) return Number(t.replace(/[,%]/g, '')) / (t.endsWith('%') ? 100 : 1);
  const [, date, hours, minutes, seconds] = (t && WHEN.exec(t)) || [];
  const day = date ? isoToSerial(date) : 0;
  if ((!date && !hours) || (date && serialToIso(day) !== date) || Number(hours ?? 0) > 23) return v;
  return day + (hours ? (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds ?? 0)) / 86_400 : 0);
}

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
