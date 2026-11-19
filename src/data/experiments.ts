import type { IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';
import type { Rule } from './tests';

// The Experiments tab: one row per planned experiment. You switch one habit
// on and off on a schedule the app sets, and the app reads what changed.

export const EXPERIMENT_COLUMNS = ['Id', 'Name', 'Habit', 'Rule', 'Value', 'Habit name', 'Outcomes', 'Schedule', 'Start', 'Weeks', 'Status', 'Note'] as const;

/**
 * - weeks: a week on, a week off (on weeks first);
 * - alternate: every other day (the first day on);
 * - random: each day picked at random, evened out each week.
 */
export type Schedule = 'weeks' | 'alternate' | 'random';
export const SCHEDULE_LABEL: Record<Schedule, string> = {
  weeks: 'A week on, a week off',
  alternate: 'Every other day',
  random: 'Random days (about half)',
};

export interface Experiment {
  id: string;
  name: string;
  source: string;
  rule: Rule | '';
  value: string;
  habitName: string;
  outcomes: string[];
  schedule: Schedule;
  start: IsoDate;
  weeks: number;
  status: 'Running' | 'Stopped' | 'Done' | string;
  note: string;
  row: number;
}

const SCHEDULES: Schedule[] = ['weeks', 'alternate', 'random'];

export function parseExperiments(rows: unknown[][]): Experiment[] {
  const t = readTable(rows);
  const out: Experiment[] = [];
  t.rows.forEach((get, i) => {
    const s = (h: string) => String(get(h) ?? '').trim();
    const start = toDate(get('Start'));
    if (!s('Id') || !start || !s('Habit')) return;
    const sch = s('Schedule').toLowerCase() as Schedule;
    out.push({
      id: s('Id'), name: s('Name') || s('Habit name'), source: s('Habit'), rule: s('Rule') as Rule | '', value: s('Value'), habitName: s('Habit name') || s('Name'),
      outcomes: s('Outcomes').split(',').map((x) => x.trim()).filter(Boolean), schedule: SCHEDULES.includes(sch) ? sch : 'weeks',
      start, weeks: Math.max(1, Math.round(toNum(get('Weeks')) ?? 4)), status: s('Status') || 'Running', note: s('Note'), row: i + 2,
    });
  });
  return out.sort((a, b) => (a.start < b.start ? 1 : -1));
}

export function experimentToRow(e: Omit<Experiment, 'row'>): string[] {
  return [e.id, e.name, e.source, e.rule, e.value, e.habitName, e.outcomes.join(', '), e.schedule, e.start, String(e.weeks), e.status, e.note];
}

export const newExperimentId = (xs: Pick<Experiment, 'id'>[]) => `x${xs.reduce((m, x) => Math.max(m, Number(x.id.replace(/\D/g, '')) || 0), 0) + 1}`;
