// Categories for filtering findings: what was measured, and what kind of habit.
import { isBodySource } from './findings';

export const MEASURE_CATS = ['Sleep', 'Weight', 'Ketosis', 'Heart and stress', 'Activity', 'Food', 'Glucose'] as const;
export const HABIT_CATS = ['Your body', 'Supplements', 'Exercise and walking', 'Food and fasting', 'Drinks', 'Evening and bedtime', 'Weekends and events'] as const;
export type MeasureCat = (typeof MEASURE_CATS)[number];
export type HabitCat = (typeof HABIT_CATS)[number];

export function measureCat(outcome: string): MeasureCat {
  if (outcome.startsWith('glucose')) return 'Glucose';
  if (outcome.startsWith('weight')) return 'Weight';
  if (outcome.startsWith('ketosis')) return 'Ketosis';
  if (/^(sleep|hrv|lowest_hr|awake|latency|readiness)/.test(outcome)) return 'Sleep';
  if (/^(stress|daytime_hr|bp_)/.test(outcome)) return 'Heart and stress';
  if (/^(steps|walk)/.test(outcome)) return 'Activity';
  return 'Food';
}

export function habitCat(source: string): HabitCat {
  if (isBodySource(source)) return 'Your body';
  if (source.startsWith('supp:')) return 'Supplements';
  if (source.startsWith('ex:') || /oura\.(walkMin|steps|eveningWalk)/.test(source)) return 'Exercise and walking';
  if (source.startsWith('field:drink.')) return 'Drinks';
  if (/oura\.(doze|bedEve|wakeOffMin)|day\.biteToBed/.test(source)) return 'Evening and bedtime';
  if (source.startsWith('dow:') || source.startsWith('event:')) return 'Weekends and events';
  return 'Food and fasting';
}

/** Splits a finding key ("source|rule|value[&…]>outcome") into its first source and outcome. */
export function keyParts(key: string): { sources: string[]; outcome: string } {
  const [habit, outcome = ''] = key.split('>');
  return { sources: habit.split('&').map((h) => h.split('|')[0]), outcome };
}
