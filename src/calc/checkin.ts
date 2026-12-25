import type { IsoDate } from '../data/dates';
import { partKey, type CheckIn, type Part } from '../data/checkins';
import { allergyLevel } from './allergy';

export interface Answers {
  /** By item key; undefined takes an answer away. Items not named keep theirs. */
  values?: Record<string, number | undefined>;
  tags?: string[];
  symptoms?: string[];
  note?: string;
}

/**
 * The day's check-in with new answers for one part put in; everything else stays
 * as it was. `hm` is when: '' for a day that's over, so no wrong time is learned.
 */
export function withAnswers(saved: CheckIn | undefined, date: IsoDate, part: Part, a: Answers, hm: string): Omit<CheckIn, 'row'> {
  const values: Record<string, number> = { ...(saved?.values ?? {}) };
  for (const [k, v] of Object.entries(a.values ?? {})) {
    if (v == null) delete values[partKey(k, part)];
    else values[partKey(k, part)] = v;
  }
  const at = (p: Part, had: string | undefined) => (part === p ? had || hm : had);
  const [mmTime, midTime, eveTime] = [at('mid_morning', saved?.mmTime), at('midday', saved?.midTime), at('evening', saved?.eveTime)];
  // One symptom list for the day: clear in the evening keeps what was ticked in the morning.
  const cleared = !!a.values && 'allergy' in a.values && !((allergyLevel({ values }) ?? 0) > 0);
  return {
    date,
    time: at('morning', saved?.time) ?? '',
    ...(mmTime ? { mmTime } : {}), ...(midTime ? { midTime } : {}), ...(eveTime ? { eveTime } : {}),
    values,
    tags: a.tags ?? saved?.tags ?? [],
    symptoms: cleared ? [] : a.symptoms ?? saved?.symptoms ?? [],
    note: a.note ?? saved?.note ?? '',
  };
}
