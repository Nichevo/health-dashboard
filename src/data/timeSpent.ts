import { addDays, type IsoDate } from './dates';
import { toDate, toNum } from './oura';
import type { DayRow } from './tracking';
import { safeText } from './write';

// The Time spent tab: how each day was spent, in minutes by group (Home, Work…),
// from LifeData's daily file. The app writes the tab itself (timeSpentFeed.ts):
// one row per day in date order, one column per group, found by its heading.

const DATE = 'Date';
/** Which version of a day's file a row came from, so only new and corrected days are fetched. */
const VERSION = 'File version';
const UNIT = ' (min)';
/** What LifeData calls time at places you marked private: many places in one, so not something to look for links with. */
export const PRIVATE_GROUP = 'Private';
/** A day with less than this known (minutes) has gaps: a group that's missing then isn't "none". */
export const KNOWN_MIN = 20 * 60;

export interface TimeDay {
  date: IsoDate;
  version: string;
  minutes: Record<string, number>;
}

const text = (v: unknown) => String(v ?? '').trim();
/** "Work" from "Work (min)", or null for a column that isn't a group. */
const groupOf = (heading: unknown) => { const h = text(heading); return h.endsWith(UNIT) ? h.slice(0, -UNIT.length).trim() || null : null; };

export function parseTimeSpent(rows: unknown[][]): TimeDay[] {
  const head = rows[0] ?? [];
  const names = head.map(text);
  const date = names.indexOf(DATE);
  const version = names.indexOf(VERSION);
  if (date < 0) return [];
  const byDate = new Map<IsoDate, TimeDay>();
  for (const r of rows.slice(1)) {
    const d = toDate(r?.[date]);
    if (!d) continue;
    const minutes: TimeDay['minutes'] = {};
    head.forEach((h, i) => {
      const g = groupOf(h);
      const n = g ? toNum(r[i]) : null;
      if (g && n != null && n > 0) minutes[g] = n;
    });
    byDate.set(d, { date: d, version: version < 0 ? '' : text(r[version]), minutes });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** One of LifeData's daily files. Null when it isn't about `date`, or has no time by group in it. */
export function readDayFile(body: string, date: IsoDate): TimeDay['minutes'] | null {
  let o: { date?: unknown; minutes?: unknown } | null;
  try { o = JSON.parse(body); } catch { return null; }
  if (!o || o.date !== date || !o.minutes || typeof o.minutes !== 'object' || Array.isArray(o.minutes)) return null;
  const out: TimeDay['minutes'] = {};
  for (const [name, n] of Object.entries(o.minutes)) {
    const g = name.trim();
    if (g && typeof n === 'number' && Number.isFinite(n) && n > 0) out[g] = (out[g] ?? 0) + Math.round(n);
  }
  return out;
}

export interface TimeWrite {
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
 * doesn't matter when two devices bring in the same days.
 */
export function planTimeWrite(rows: unknown[][], days: TimeDay[]): TimeWrite | null {
  const head = (rows[0] ?? []).map(text);
  const before = head.length;
  const column = (name: string) => { const i = head.indexOf(name); return i >= 0 ? i : head.push(name) - 1; };
  const date = column(DATE);
  const version = column(VERSION);
  const groups = new Map(days.flatMap((d) => Object.keys(d.minutes)).map((g) => [g, column(`${g}${UNIT}`)]));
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
  const lines = new Map([...kept].map(([d, r]) => { const line = cells(r); line[date] = d; return [d, line]; }));
  for (const d of days) {
    const line = lines.get(d.date) ?? cells([]);
    head.forEach((h, i) => { if (groupOf(h)) line[i] = ''; });
    for (const [g, n] of Object.entries(d.minutes)) line[groups.get(g)!] = n;
    line[date] = d.date;
    line[version] = d.version;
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

/** Where a day's minutes go on its Tracking day. */
export const TIME_FIELD = 'time.';
/** Findings are remembered by a key in which | > & and ~ mean something, so those can't be in a name. */
export const timeField = (group: string) => `${TIME_FIELD}${group.replace(/&/g, '+').replace(/[|>~]/g, ' ').replace(/\s+/g, ' ').trim()}`;

/**
 * Copies each day's minutes onto its Tracking day as time.<group>. A group
 * that isn't in a day's file was 0 minutes, but only on a day that is known
 * nearly whole, and between the first and last day the group was seen: before
 * and after that it may have had another name.
 */
export function mergeTimeSpent(days: DayRow[], spent: TimeDay[]): void {
  const seen = new Map<string, { first: IsoDate; last: IsoDate }>();
  const fields = spent.map((t) => {
    const f: Record<string, number> = {};
    for (const [g, n] of Object.entries(t.minutes)) {
      if (g === PRIVATE_GROUP) continue;
      const k = timeField(g);
      f[k] = (f[k] ?? 0) + n;
      seen.set(k, { first: seen.get(k)?.first ?? t.date, last: t.date });
    }
    return f;
  });
  const by = new Map(days.map((d) => [d.date, d]));
  spent.forEach((t, i) => {
    const d = by.get(t.date);
    if (!d || Object.values(t.minutes).reduce((a, b) => a + b, 0) < KNOWN_MIN) return;
    for (const [k, s] of seen) if (t.date >= s.first && t.date <= s.last) d.f[k] = fields[i][k] ?? 0;
  });
}

/** The groups on the days, by field, the ones with most time first. */
export function timeGroups(spent: TimeDay[]): string[] {
  const total = new Map<string, number>();
  for (const t of spent) for (const [g, n] of Object.entries(t.minutes)) if (g !== PRIVATE_GROUP) total.set(timeField(g), (total.get(timeField(g)) ?? 0) + n);
  return [...total].sort((a, b) => b[1] - a[1]).map(([k]) => k.slice(TIME_FIELD.length));
}

/** Yesterday, the newest day a file can be about, isn't in yet. */
export const waitsForYesterday = (spent: TimeDay[], today: IsoDate) => (spent[spent.length - 1]?.date ?? '') < addDays(today, -1);
