// Training load: how much work each muscle group got, from the moves you log.
// Reps and minutes don't add up, so each move is counted in "sessions": the
// amount you did over your level for it now (with a weight, reps times kg over
// the level's reps times kg). A move counts in full for the group its main
// muscle is in and by half for the groups it only helps with.
// A move can set its own session size instead (15 fast minutes for the
// fast-interval walk). Normal walking doesn't count: see exercises.ts.

import { addDays, weekStart, type IsoDate } from '../data/dates';
import type { ExerciseModel } from './exerciseModel';
import { MOVES, type MoveInfo, type Muscle } from './exercises';

export const GROUPS = ['Chest', 'Shoulders', 'Arms', 'Back', 'Core', 'Legs'] as const;
export type Group = (typeof GROUPS)[number];

const GROUP_OF: Record<Muscle, Group> = {
  chest: 'Chest',
  shoulders: 'Shoulders', reardelts: 'Shoulders',
  biceps: 'Arms', triceps: 'Arms', forearms: 'Arms',
  traps: 'Back', upperback: 'Back', lats: 'Back', lowerback: 'Back',
  abs: 'Core', obliques: 'Core',
  quads: 'Legs', hamstrings: 'Legs', glutes: 'Legs', calves: 'Legs',
};

/** 1 for the group a move is mainly for, 0.5 for groups it helps with. */
export function groupShares(m: Pick<MoveInfo, 'muscles'>): Map<Group, number> {
  const out = new Map<Group, number>();
  m.muscles.forEach((mu, i) => {
    const g = GROUP_OF[mu];
    if (!out.has(g)) out.set(g, i === 0 ? 1 : 0.5);
  });
  return out;
}

/** Sessions of work per group for each day with a logged move. */
export function dailyLoad(ex: Pick<ExerciseModel, 'amounts' | 'levels'>): Map<IsoDate, Map<Group, number>> {
  const out = new Map<IsoDate, Map<Group, number>>();
  for (const m of MOVES) {
    const l = ex.levels.get(m.key);
    if (!l || !(l.level > 0)) continue;
    const shares = groupShares(m);
    for (const [date, a] of ex.amounts.get(m.key) ?? []) {
      if (a.v <= 0) continue;
      // A day with no weight noted counts as the level's weight.
      const work = m.session ? a.v / m.session : (a.v / l.level) * (l.kg && a.kg ? a.kg / l.kg : 1);
      const day = out.get(date) ?? new Map<Group, number>();
      for (const [g, s] of shares) day.set(g, (day.get(g) ?? 0) + work * s);
      out.set(date, day);
    }
  }
  return out;
}

export type LoadWord = 'none' | 'less' | 'usual' | 'more' | 'new';

export interface GroupLoad {
  group: Group;
  /** Sessions in the last 7 days, today included. */
  last7: number;
  /** An average week in the 4 weeks before those 7 days; null without at least 2 weeks of work in them. */
  usual: number | null;
  word: LoadWord;
}

const sum = (load: Map<IsoDate, Map<Group, number>>, g: Group, from: IsoDate, to: IsoDate) => {
  let t = 0;
  for (const [d, m] of load) if (d >= from && d <= to) t += m.get(g) ?? 0;
  return t;
};

export function groupLoads(load: Map<IsoDate, Map<Group, number>>, today: IsoDate): GroupLoad[] {
  return GROUPS.map((group) => {
    const last7 = sum(load, group, addDays(today, -6), today);
    const weeks = [1, 2, 3, 4].map((i) => sum(load, group, addDays(today, -7 * i - 6), addDays(today, -7 * i)));
    const usual = weeks.filter((w) => w > 0).length >= 2 ? weeks.reduce((a, b) => a + b, 0) / 4 : null;
    const word: LoadWord = last7 === 0 ? 'none' : usual == null ? 'new' : last7 > usual * 1.5 ? 'more' : last7 < usual * 0.5 ? 'less' : 'usual';
    return { group, last7, usual, word };
  });
}

/** Sessions per week (Monday start) for one group, oldest first, this week last. */
export function weeklyLoad(load: Map<IsoDate, Map<Group, number>>, group: Group, today: IsoDate, weeks = 12): { week: IsoDate; v: number }[] {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(first, 7 * i);
    return { week, v: sum(load, group, week, addDays(week, 6)) };
  });
}
