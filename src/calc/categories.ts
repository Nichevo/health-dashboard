// Categories for filtering findings: what was measured, and what kind of habit.
import { isBodySource } from './findings';
import { MOOD_OUTCOME } from './testEngine';

export const MEASURE_CATS = ['Sleep', 'Weight', 'Ketosis', 'Heart and stress', 'Activity', 'Food', 'Glucose', 'How you feel', 'Skin and gut', 'Allergy'] as const;
export const HABIT_CATS = ['Your body', 'Supplements', 'Exercise and walking', 'Food and fasting', 'Drinks', 'Evening and bedtime', 'Weekends and events', 'Day tags', 'Time spent'] as const;
export type MeasureCat = (typeof MEASURE_CATS)[number];
export type HabitCat = (typeof HABIT_CATS)[number];

export function measureCat(outcome: string): MeasureCat {
  if (outcome.startsWith('check_allergy')) return 'Allergy';
  if (/^check_(eczema|stool|digestion)/.test(outcome)) return 'Skin and gut';
  if (outcome.startsWith('check_') || outcome === MOOD_OUTCOME) return 'How you feel';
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
  if (source.startsWith('field:tag.')) return 'Day tags';
  if (source.startsWith('field:time.')) return 'Time spent';
  if (source.startsWith('supp:')) return 'Supplements';
  if (source.startsWith('ex:') || /oura\.(walkMin|steps|eveningWalk)/.test(source)) return 'Exercise and walking';
  if (source.startsWith('field:drink.')) return 'Drinks';
  if (/oura\.(doze|bedEve|wakeOffMin)|day\.(biteToBed|bedToLights)/.test(source)) return 'Evening and bedtime';
  if (source.startsWith('dow:') || source.startsWith('event:')) return 'Weekends and events';
  return 'Food and fasting';
}

/** Splits a finding key ("source|rule|value[&…]>outcome") into its first source and outcome. */
export function keyParts(key: string): { sources: string[]; outcome: string } {
  const [habit, outcome = ''] = key.split('>');
  return { sources: habit.split('&').map((h) => h.split('|')[0]), outcome };
}
