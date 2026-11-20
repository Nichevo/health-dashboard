import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import type { Rule, TestDef } from '../data/tests';
import { OUTCOMES, evaluate } from './testEngine';

// Test ideas: every habit you log against a handful of outcomes over the
// last year, the same way a test reads them. The biggest, steadiest gaps
// become suggestions. They are leads, not answers: one year of history has
// many chance links, which a proper on/off test then checks.

export interface IdeaSource {
  source: string;
  rule: Rule;
  value: string;
  /** "On days you …" */
  phrase: string;
  /** Short name for a test, e.g. "Walk 45 min+". */
  name: string;
}

export interface Idea {
  key: string;
  src: IdeaSource;
  outcome: string;
  outcomeLabel: string;
  unit: string;
  test: number;
  other: number;
  gap: number;
  z: number;
  better: boolean;
  n: [number, number];
  strength: 'strong' | 'some';
}

/** Outcomes worth suggesting tests for. */
export const IDEA_OUTCOMES = ['sleep_score_night', 'sleep_hours_night', 'hrv_night', 'lowest_hr_night', 'awake_night', 'stress_same', 'weight_change_next', 'ketosis_next', 'bp_am_sys_next'];

export function ideaSources(supplements: string[], s: { walkTargetMin: number; stepsTarget: number; netCarbsLimit: number; fastGoalHours: number }): IdeaSource[] {
  return [
    ...supplements.map((x) => ({ source: `supp:${x}`, rule: 'marked' as Rule, value: '', phrase: `took ${x}`, name: x })),
    { source: 'ex:any', rule: 'marked', value: '', phrase: 'did strength exercises', name: 'Strength exercise' },
    { source: 'field:oura.walkMin', rule: 'at_least', value: String(s.walkTargetMin), phrase: `walked ${s.walkTargetMin} min or more`, name: `Walk ${s.walkTargetMin} min+` },
    { source: 'field:oura.steps', rule: 'at_least', value: String(s.stepsTarget), phrase: `did ${s.stepsTarget.toLocaleString('en-NZ')}+ steps`, name: `${s.stepsTarget.toLocaleString('en-NZ')}+ steps` },
    { source: 'field:oura.eveningWalk', rule: 'marked', value: '', phrase: 'walked after 17:00', name: 'Evening walk' },
    { source: 'field:oura.doze', rule: 'below', value: '1', phrase: "didn't doze in the evening", name: 'No evening doze' },
    { source: 'field:food.netCarbs', rule: 'below', value: String(s.netCarbsLimit), phrase: `kept net carbs under ${s.netCarbsLimit} g`, name: `Net carbs under ${s.netCarbsLimit} g` },
    { source: 'field:fast.hours', rule: 'at_least', value: String(s.fastGoalHours), phrase: `fasted ${s.fastGoalHours} h or more`, name: `Fast ${s.fastGoalHours} h+` },
    { source: 'field:day.biteToBed', rule: 'at_least', value: '3', phrase: 'finished eating 3 h or more before bed', name: 'Last bite 3 h+ before bed' },
    { source: 'field:fastStart', rule: 'before_time', value: '19:00', phrase: 'finished eating before 19:00', name: 'Dinner before 19:00' },
    { source: 'field:drink.lastCoffee', rule: 'before_time', value: '12:00', phrase: 'had your last coffee before 12:00', name: 'Last coffee before 12:00' },
    { source: 'field:drink.coffeeMl', rule: 'at_least', value: '500', phrase: 'had 500 ml+ of coffee', name: 'Coffee 500 ml+' },
    { source: 'field:drink.lateMl', rule: 'below', value: '351', phrase: 'drank under 350 ml after 20:00', name: 'Less to drink after 20:00' },
    { source: 'field:drink.caffeineMg', rule: 'at_least', value: '300', phrase: 'had 300 mg+ of caffeine', name: 'Caffeine 300 mg+' },
    { source: 'field:drink.caffeineBed', rule: 'at_least', value: '50', phrase: 'still had 50 mg+ of caffeine active at bedtime', name: 'Caffeine at bedtime 50 mg+' },
    { source: 'field:drink.alcoholDay', rule: 'marked', value: '', phrase: 'had alcohol', name: 'Alcohol day' },
    { source: 'field:drink.lateTeaMl', rule: 'below', value: '1', phrase: 'had no tea after 19:00', name: 'No tea after 19:00' },
    { source: 'field:food.bigDay', rule: 'at_least', value: '1', phrase: 'had a big container-food day', name: 'Big container day' },
    { source: 'field:food.wentBack', rule: 'at_least', value: '1', phrase: 'went back for seconds', name: 'Going back for seconds' },
    { source: 'field:histamine', rule: 'at_least', value: '10', phrase: 'had 10+ histamine points', name: 'High-histamine day' },
  ];
}

/** Ideas from the last `days` days, at most `max`, one per habit, skipping pairs already tested. */
export function findIdeas(byDate: Map<IsoDate, DayRow>, sources: IdeaSource[], tests: TestDef[], today: IsoDate, max = 5, days = 365): Idea[] {
  const tested = new Set(tests.map((t) => `${t.testSource}|${t.outcome}`));
  const testedSource = new Set(tests.filter((t) => t.kind === 'compare').map((t) => t.testSource));
  const start = addDays(today, -days);
  const best = new Map<string, Idea>();
  for (const src of sources) {
    for (const oid of IDEA_OUTCOMES) {
      if (tested.has(`${src.source}|${oid}`)) continue;
      const o = OUTCOMES.find((x) => x.id === oid)!;
      const r = evaluate({ testSource: src.source, testRule: src.rule, testValue: src.value, outcome: oid, start, end: today, daysEachSide: 15, better: '' }, byDate, today);
      // Both sides need real numbers, and the habit can't be (almost) every day or never.
      if (r.test.length < 15 || r.comparison.length < 15 || r.z == null || r.gap == null || r.testMean == null || r.compMean == null) continue;
      const az = Math.abs(r.z);
      if (az < 2.5) continue;
      const idea: Idea = {
        key: `${src.source}|${oid}`,
        src,
        outcome: oid,
        outcomeLabel: o.label,
        unit: o.unit ?? '',
        test: r.testMean,
        other: r.compMean,
        gap: r.gap,
        z: r.z,
        better: (r.gap > 0) === (o.better === 'higher'),
        n: [r.test.length, r.comparison.length],
        strength: az >= 3.5 ? 'strong' : 'some',
      };
      const prev = best.get(src.source);
      if (!prev || Math.abs(prev.z) < az) best.set(src.source, idea);
    }
  }
  // Habits already being tested go last.
  return [...best.values()]
    .sort((a, b) => Number(testedSource.has(a.src.source)) - Number(testedSource.has(b.src.source)) || Math.abs(b.z) - Math.abs(a.z))
    .slice(0, max);
}
