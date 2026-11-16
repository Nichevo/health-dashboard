import type { IsoDate } from './dates';
import { date as readDate } from './settings';

// Self-tests live in a "Tests" tab in the user's sheet: one row per test round.
// Adding a test in the app appends a row, so new tests never need code changes.

export const TESTS_TAB = 'Tests';

export const TEST_COLUMNS = [
  'id', 'name', 'category', 'kind', 'status', 'round',
  'test_source', 'test_rule', 'test_value',
  'compare', 'outcome', 'read_when', 'better',
  'start', 'end', 'days_each_side', 'notes', 'retest_after_days',
  'and_source', 'and_rule', 'and_value',
] as const;

/**
 * compare: test days vs comparison days on one outcome.
 * event:   each time the test rule holds, how many days until the outcome recovers.
 * alert:   the source's last 28 days vs the 28 before, flagged past a limit.
 * history: a question answered from the years already in the sheet.
 * planned: text only, e.g. waiting for a data source.
 * pair:    a combination of two habits to watch (test_* and and_*), read as a 2×2.
 */
export type TestKind = 'compare' | 'event' | 'alert' | 'history' | 'planned' | 'pair';
export type ReadWhen = 'same_day' | 'that_night' | 'next_morning' | 'three_mornings' | 'next_week';
export type Rule = 'marked' | 'at_least' | 'below' | 'before_time' | 'after_time' | 'on_dates';

export interface TestDef {
  id: string;
  name: string;
  category: string;
  kind: TestKind;
  status: string;
  round: number;
  testSource: string;
  testRule: Rule | '';
  testValue: string;
  compare: string;
  outcome: string;
  readWhen: ReadWhen | '';
  better: 'higher' | 'lower' | '';
  start?: IsoDate;
  end?: IsoDate;
  daysEachSide: number;
  notes: string;
  /** Days after it ends to suggest running it again; 0 = never. */
  retestAfterDays: number;
  /** A second condition: test days need both (a combination). */
  andSource?: string;
  andRule?: Rule | '';
  andValue?: string;
  /** 1-based sheet row. */
  row: number;
}

export const CATEGORIES = ['Sleep and stress', 'Weight loss', 'Portion control', 'Glucose', 'Fitness', 'History'];

export const READ_WHEN_LABELS: Record<ReadWhen, string> = {
  same_day: 'same day',
  that_night: 'that night',
  next_morning: 'next morning',
  three_mornings: '3 mornings later',
  next_week: 'next week',
};

export const RULE_LABELS: Record<Rule, string> = {
  marked: 'is marked',
  at_least: 'at least',
  below: 'below',
  before_time: 'before',
  after_time: 'after',
  on_dates: 'on',
};

/** A time typed into the sheet becomes a fraction of a day; turn it back into HH:MM for time rules. */
function valueOf(v: unknown, rule: string): string {
  if (typeof v === 'number' && rule.endsWith('_time') && v >= 0 && v < 1) {
    const m = Math.round(v * 1440);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
  return String(v ?? '').trim();
}

export function parseTests(rows: unknown[][]): TestDef[] {
  if (!rows.length) return [];
  const header = rows[0].map((h) => String(h ?? '').trim().toLowerCase());
  const idx = (k: string) => header.indexOf(k);
  const get = (r: unknown[], k: string) => {
    const i = idx(k);
    return i >= 0 ? String(r[i] ?? '').trim() : '';
  };
  const out: TestDef[] = [];
  rows.slice(1).forEach((r, i) => {
    const name = get(r, 'name');
    if (!name) return;
    out.push({
      id: get(r, 'id') || `row${i + 2}`,
      name,
      category: get(r, 'category') || 'Other',
      kind: (get(r, 'kind') as TestKind) || 'compare',
      status: get(r, 'status') || 'Planned',
      round: Number(get(r, 'round')) || 1,
      testSource: get(r, 'test_source'),
      testRule: get(r, 'test_rule') as Rule | '',
      testValue: valueOf(r[idx('test_value')], get(r, 'test_rule')),
      compare: get(r, 'compare') || 'all other days',
      outcome: get(r, 'outcome'),
      readWhen: get(r, 'read_when') as ReadWhen | '',
      better: get(r, 'better') as TestDef['better'],
      // Dates typed or saved into the sheet become date cells, which read back as day numbers.
      start: readDate(get(r, 'start')),
      end: readDate(get(r, 'end')),
      daysEachSide: Number(get(r, 'days_each_side')) || 7,
      notes: get(r, 'notes'),
      retestAfterDays: Number(get(r, 'retest_after_days')) || 0,
      andSource: get(r, 'and_source') || undefined,
      andRule: (get(r, 'and_rule') as Rule | '') || undefined,
      andValue: idx('and_value') >= 0 ? valueOf(r[idx('and_value')], get(r, 'and_rule')) : undefined,
      row: i + 2,
    });
  });
  return out;
}

export function testToRow(t: Omit<TestDef, 'row'>): (string | number)[] {
  const map: Record<(typeof TEST_COLUMNS)[number], string | number> = {
    id: t.id,
    name: t.name,
    category: t.category,
    kind: t.kind,
    status: t.status,
    round: t.round,
    test_source: t.testSource,
    test_rule: t.testRule,
    test_value: t.testValue,
    compare: t.compare,
    outcome: t.outcome,
    read_when: t.readWhen,
    better: t.better,
    start: t.start ?? '',
    end: t.end ?? '',
    days_each_side: t.daysEachSide,
    notes: t.notes,
    retest_after_days: t.retestAfterDays || '',
    and_source: t.andSource ?? '',
    and_rule: t.andRule ?? '',
    and_value: t.andValue ?? '',
  };
  return TEST_COLUMNS.map((c) => map[c]);
}

export function newTestId(existing: TestDef[]): string {
  const nums = existing.map((t) => Number(t.id.replace(/^t/, ''))).filter(Number.isFinite);
  return `t${(nums.length ? Math.max(...nums) : 0) + 1}`;
}

/** Archived tests keep their row and results but leave the active lists. */
export const isArchived = (t: Pick<TestDef, 'status'>) => /^archived/i.test(t.status);
