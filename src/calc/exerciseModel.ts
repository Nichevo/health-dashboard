import type { IsoDate } from '../data/dates';
import type { ExLogRow, LevelRow } from '../data/exercise';
import type { DayRow } from '../data/tracking';
import { BUILT_IN, MOVES, levelConfigs, moveInfo, type LevelConfig, type Muscle } from './exercises';
import { levelState, type DayAmount, type LevelState } from './levels';

export interface ExerciseModel {
  configs: LevelConfig[];
  /** Levels by exercise key (built-in, added, walk, steps). */
  levels: Map<string, LevelState>;
  /** Amounts per exercise per day. */
  amounts: Map<string, Map<IsoDate, DayAmount>>;
  rows: LevelRow[];
  log: ExLogRow[];
}

interface Inputs {
  days: DayRow[];
  /** Days that have Oura data, with walking minutes and steps. */
  oura: { date: IsoDate; walkMin: number | null; steps: number | null }[];
  raw: Record<string, string>;
  strengthGoodDays: number;
  rows: LevelRow[];
  log: ExLogRow[];
  today: IsoDate;
}

export function buildExercise(x: Inputs): ExerciseModel {
  const configs = levelConfigs(x.raw, x.strengthGoodDays);
  const amounts = new Map<string, Map<IsoDate, DayAmount>>();
  for (const c of configs) amounts.set(c.key, new Map());
  for (const d of x.days) {
    for (const k of BUILT_IN) {
      const e = d.ex[k];
      if (e?.actual != null && e.actual > 0) amounts.get(k)?.set(d.date, { v: e.actual, kg: e.kg ?? null });
    }
  }
  for (const l of x.log) {
    const m = amounts.get(l.exercise);
    if (!m) continue;
    if (l.amount <= 0) {
      // A weight-only row: the kg used that day for reps logged in Tracking.
      const p = m.get(l.date);
      if (l.kg != null && p) m.set(l.date, { ...p, kg: l.kg });
      continue;
    }
    const prev = m.get(l.date);
    m.set(l.date, { v: (prev?.v ?? 0) + l.amount, kg: l.kg ?? prev?.kg ?? null });
  }
  for (const o of x.oura) {
    if (o.walkMin != null) amounts.get('walk')!.set(o.date, { v: o.walkMin, kg: null });
    if (o.steps != null) amounts.get('steps')!.set(o.date, { v: o.steps, kg: null });
  }
  // Dumbbell moves with no weights set use the weights you've logged.
  for (const c of configs) {
    if (c.weights.length || !moveInfo(c.key)?.weighted) continue;
    c.weights = [...new Set([...amounts.get(c.key)!.values()].map((a) => a.kg).filter((k): k is number => !!k && k > 0))].sort((a, b) => a - b);
  }
  const levels = new Map<string, LevelState>();
  for (const c of configs) levels.set(c.key, levelState(c, amounts.get(c.key)!, x.rows, x.today));
  return { configs, levels, amounts, rows: x.rows, log: x.log };
}

/** New rows for the Exercise levels tab (starts, step ups and so on found since the last load). */
export function pendingLevelRows(ex: ExerciseModel): LevelState['changes'] {
  return [...ex.levels.values()].flatMap((l) => l.changes);
}

/** Days each muscle was worked from `from` to `to`, from the logged moves. */
export function muscleDays(ex: ExerciseModel, from: IsoDate, to: IsoDate): Map<Muscle, number> {
  const days = new Map<Muscle, Set<IsoDate>>();
  for (const m of MOVES) {
    const a = ex.amounts.get(m.key);
    if (!a) continue;
    for (const [d, v] of a) {
      if (d < from || d > to || v.v <= 0) continue;
      for (const mu of m.muscles) {
        if (!days.has(mu)) days.set(mu, new Set());
        days.get(mu)!.add(d);
      }
    }
  }
  return new Map([...days].map(([k, s]) => [k, s.size]));
}

/** The muscles walking works. */
export const WALK_MUSCLES: Muscle[] = ['calves', 'quads', 'hamstrings', 'glutes'];

/** Days from `from` to `to` you reached your walking target. */
export function walkDays(ex: Pick<ExerciseModel, 'amounts' | 'levels'>, from: IsoDate, to: IsoDate): number {
  const target = ex.levels.get('walk')?.level ?? 0;
  if (!(target > 0)) return 0;
  return [...(ex.amounts.get('walk') ?? [])].filter(([d, a]) => d >= from && d <= to && a.v >= target).length;
}

/** Moves not in your routine that work the muscles you haven't worked. */
export function gapMoves(ex: ExerciseModel, worked: Map<Muscle, number>): { key: string; covers: Muscle[] }[] {
  const mine = new Set(ex.configs.map((c) => c.key));
  return MOVES.filter((m) => !mine.has(m.key))
    .map((m) => ({ key: m.key, covers: m.muscles.filter((mu) => !worked.get(mu)) }))
    .filter((g) => g.covers.length)
    .sort((a, b) => b.covers.length - a.covers.length);
}

/** Today's strength levels and amounts (built-in and added moves), in the shape the Today and Activity cards use. */
export function strengthLevels(ex: ExerciseModel, date: IsoDate): { key: string; label: string; unit: string; target: number | null; actual: number | null; kg: number | null }[] {
  return ex.configs.filter((c) => c.key !== 'walk' && c.key !== 'steps').map((c) => {
    const l = ex.levels.get(c.key);
    return { key: c.key, label: c.name, unit: c.unit, target: l?.level ?? null, actual: ex.amounts.get(c.key)?.get(date)?.v ?? null, kg: l?.kg ?? null };
  });
}

/** Walking and steps targets: the current levels. */
export function activityTargets(ex: ExerciseModel, fallback: { walkTargetMin: number; stepsTarget: number }): { walkTargetMin: number; stepsTarget: number } {
  return {
    walkTargetMin: ex.levels.get('walk')?.level ?? fallback.walkTargetMin,
    stepsTarget: ex.levels.get('steps')?.level ?? fallback.stepsTarget,
  };
}
