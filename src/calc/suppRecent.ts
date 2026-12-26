import type { IsoDate } from '../data/dates';
import type { SuppTake } from '../data/supplements';
import { keyOf } from './supplements';

// The "Last 2 days" list on the Supplements page: log rows grouped the way they
// were ticked, so a correction changes a whole tick. A bottle tick wrote one
// row per ingredient (same date, time, slot and bottle): that is one group.
// A tick without a bottle is one row, one group.

export interface RecentTake {
  /** What the line is called: the bottle, else the supplement. */
  title: string;
  date: IsoDate;
  time: string;
  slot: string;
  bottle: string;
  /** Capsules / tablets for a bottle tick (from the Pills column). */
  pills: number | null;
  rows: SuppTake[];
  /** The same tick is in the log more than once (an earlier double save). */
  twice: boolean;
  /** A plain take of a supplement that a bottle also logged in this slot that day. */
  alsoBottle: boolean;
}

/** The group a logged take belongs to. */
export const takeGroup = (log: SuppTake[], t: SuppTake): RecentTake | null =>
  recentTakes(log, [t.date]).find((g) => g.time === t.time && g.slot === t.slot && g.bottle === (t.bottle ?? '') && g.rows.some((r) => keyOf(r.name) === keyOf(t.name))) ?? null;

export function recentTakes(log: SuppTake[], days: IsoDate[]): RecentTake[] {
  const want = new Set(days);
  const groups: RecentTake[] = [];
  const byKey = new Map<string, RecentTake>();
  for (const t of log) {
    if (!want.has(t.date)) continue;
    const bottle = t.bottle ?? '';
    if (bottle) {
      // Rows of one bottle tick; a second copy of an ingredient starts a second group (logged twice).
      const base = `${t.date}|${t.time}|${t.slot}|${keyOf(bottle)}`;
      let n = 0;
      let g = byKey.get(`${base}|${n}`);
      while (g && g.rows.some((r) => keyOf(r.name) === keyOf(t.name))) g = byKey.get(`${base}|${++n}`);
      if (!g) {
        g = { title: bottle, date: t.date, time: t.time, slot: t.slot, bottle, pills: t.pills, rows: [], twice: false, alsoBottle: false };
        byKey.set(`${base}|${n}`, g);
        groups.push(g);
      }
      g.rows.push(t);
    } else {
      groups.push({ title: t.name, date: t.date, time: t.time, slot: t.slot, bottle: '', pills: t.pills, rows: [t], twice: false, alsoBottle: false });
    }
  }
  const sig = (g: RecentTake) => `${g.date}|${g.time}|${g.slot}|${keyOf(g.bottle)}|${g.rows.map((r) => `${keyOf(r.name)}:${r.amount ?? ''}`).sort().join(',')}`;
  const seen = new Map<string, number>();
  for (const g of groups) seen.set(sig(g), (seen.get(sig(g)) ?? 0) + 1);
  for (const g of groups) {
    g.twice = (seen.get(sig(g)) ?? 0) > 1;
    if (!g.bottle) {
      const name = keyOf(g.rows[0].name);
      g.alsoBottle = groups.some((o) => o.bottle && o.date === g.date && o.slot === g.slot && o.rows.some((r) => keyOf(r.name) === name));
    }
  }
  // Newest first: by day, then time (the order rows were written breaks ties).
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (a.g.date === b.g.date ? (a.g.time === b.g.time ? b.i - a.i : b.g.time.localeCompare(a.g.time)) : b.g.date.localeCompare(a.g.date)))
    .map((x) => x.g);
}
