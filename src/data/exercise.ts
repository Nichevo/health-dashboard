import type { IsoDate } from './dates';
import { readTable, toDate } from './oura';

// Two app tabs:
// - Exercise levels: one row each time a level changes (start, step up, ease
//   back, or set by hand). The latest row on or before a day is that day's level.
// - Exercise log: amounts for moves added from the guide (the five built-in
//   moves keep logging into Tracking's Actual columns).

export const LEVELS_TAB = 'Exercise levels';
export const LEVEL_COLUMNS = ['Date', 'Exercise', 'Level', 'Unit', 'Weight (kg)', 'Why'] as const;

export type LevelWhy = 'Start' | 'Step up' | 'Heavier' | 'Ease back' | 'Restart' | 'Set by hand';

export interface LevelRow {
  date: IsoDate;
  exercise: string;
  level: number;
  unit: string;
  kg: number | null;
  why: string;
  row: number;
}

const toNum = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(String(v ?? '').replace(',', '.').trim());
  return String(v ?? '').trim() !== '' && Number.isFinite(n) ? n : null;
};

export function parseLevels(rows: unknown[][]): LevelRow[] {
  const t = readTable(rows);
  const out: LevelRow[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    const exercise = String(get('Exercise') ?? '').trim().toLowerCase();
    const level = toNum(get('Level'));
    if (!date || !exercise || level == null) return;
    out.push({ date, exercise, level, unit: String(get('Unit') ?? '').trim(), kg: toNum(get('Weight (kg)')), why: String(get('Why') ?? '').trim(), row: i + 2 });
  });
  // Same day: later rows win, so keep sheet order within a date.
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.row - b.row));
}

export function levelToRow(r: Omit<LevelRow, 'row'>): (string | number)[] {
  return [r.date, r.exercise, r.level, r.unit, r.kg ?? '', r.why];
}

export const EX_LOG_TAB = 'Exercise log';
export const EX_LOG_COLUMNS = ['Date', 'Exercise', 'Amount', 'Unit', 'Weight (kg)', 'Note'] as const;

export interface ExLogRow {
  date: IsoDate;
  exercise: string;
  amount: number;
  kg: number | null;
  row: number;
}

export function parseExLog(rows: unknown[][]): ExLogRow[] {
  const t = readTable(rows);
  const out: ExLogRow[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    const exercise = String(get('Exercise') ?? '').trim().toLowerCase();
    const amount = toNum(get('Amount'));
    if (!date || !exercise || amount == null) return;
    out.push({ date, exercise, amount, kg: toNum(get('Weight (kg)')), row: i + 2 });
  });
  return out;
}

export function exLogToRow(r: Omit<ExLogRow, 'row'> & { unit: string }): (string | number)[] {
  return [r.date, r.exercise, r.amount, r.unit, r.kg ?? '', ''];
}
