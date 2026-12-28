import type { IsoDate } from './dates';
import { toDate } from './oura';
import { safeText } from './write';

// Tabs the app fills by itself from another app's files: one row per day, in
// date order, with columns found by their heading.

const DATE = 'Date';
const text = (v: unknown) => String(v ?? '').trim();

export interface TabWrite {
  columns: number;
  /** Rows the tab has to have room for. */
  rows: number;
  /** The headings, when there are new ones. */
  header?: unknown[];
  /** The first row that changes (from 1), and everything from there down. */
  from: number;
  values: unknown[][];
}

/**
 * What to write so the tab has these days too, in date order. Days it has
 * already are replaced, all others stay. Doing it twice changes nothing, so it
 * doesn't matter when two devices bring in the same days. `headings` are the
 * columns there have to be, and `clears` says which are emptied on a day that
 * has nothing for them.
 */
export function planDayWrite(rows: unknown[][], headings: string[], days: { date: IsoDate; cells: Record<string, unknown> }[], clears: (heading: string) => boolean): TabWrite | null {
  const head = (rows[0] ?? []).map(text);
  const before = head.length;
  for (const h of headings) if (!head.includes(h)) head.push(h);
  const date = head.indexOf(DATE);
  const width = head.length;
  const cells = (r: unknown[]) => Array.from({ length: width }, (_, i) => { const v = r[i] ?? ''; return typeof v === 'string' ? safeText(v) : v; });

  const old = rows.slice(1);
  const kept = new Map<IsoDate, unknown[]>();
  const loose: unknown[][] = [];
  for (const r of old) {
    const d = toDate(r?.[date]);
    if (d) kept.set(d, r);
    // A row without a date is yours: it goes below the days.
    else if (r?.some((v) => text(v) !== '')) loose.push(r);
  }
  const lines = new Map<IsoDate, unknown[]>([...kept].map(([d, r]) => { const line = cells(r); line[date] = d; return [d, line]; }));
  for (const d of days) {
    const line = lines.get(d.date) ?? cells([]);
    head.forEach((h, i) => { if (clears(h)) line[i] = ''; });
    for (const [h, v] of Object.entries(d.cells)) line[head.indexOf(h)] = v;
    line[date] = d.date;
    lines.set(d.date, line);
  }
  const next = [...[...lines].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, l]) => l), ...loose.map(cells)];
  while (next.length < old.length) next.push(cells([]));

  const same = (a: unknown[], b: unknown[] | undefined) => a.every((v, i) => (i === date ? v === toDate(b?.[i]) || text(v) === text(b?.[i]) : text(v) === text(safeText(text(b?.[i])))));
  const first = next.findIndex((l, i) => !same(l, old[i]));
  if (first < 0 && width === before) return null;
  return {
    columns: width,
    rows: next.length + 1,
    ...(width > before ? { header: head.map(safeText) } : {}),
    from: first < 0 ? 0 : first + 2,
    values: first < 0 ? [] : next.slice(first),
  };
}
