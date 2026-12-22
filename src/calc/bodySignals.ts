// One line about your body on Today: how many of last night's signals sit in
// your own usual range (the middle 80% of the 60 days before), and which don't.

import { addDays, type IsoDate } from '../data/dates';
import type { OuraDay } from '../data/oura';
import { againstNormal } from './dayView';
import type { Where } from './normal';

export interface Signal {
  label: string;
  text: string;
  usual: string;
  where: Where;
  /** Outside your usual on the better side. */
  good: boolean;
}

export interface BodySignals {
  /** The morning the night ended on. */
  date: IsoDate;
  signals: Signal[];
  outside: Signal[];
}

const SIGNALS: { label: string; get: (d: OuraDay) => number | null; dp: number; unit: string; better: 'high' | 'low' }[] = [
  { label: 'Sleep score', get: (d) => d.sleepScore, dp: 0, unit: '', better: 'high' },
  { label: 'Time asleep', get: (d) => (d.sleepMin != null ? d.sleepMin / 60 : null), dp: 1, unit: 'h', better: 'high' },
  { label: 'HRV', get: (d) => d.hrv, dp: 0, unit: 'ms', better: 'high' },
  { label: 'Lowest heart rate', get: (d) => d.lowestHr, dp: 0, unit: 'bpm', better: 'low' },
  { label: 'Readiness', get: (d) => d.readiness, dp: 0, unit: '', better: 'high' },
];

/** The latest night, today's or yesterday's; null when there's no recent night or too little history. */
export function bodySignals(days: OuraDay[], today: IsoDate): BodySignals | null {
  for (const date of [today, addDays(today, -1)]) {
    const d = days.find((x) => x.date === date);
    if (!d) continue;
    const signals: Signal[] = [];
    for (const s of SIGNALS) {
      const v = s.get(d);
      const w = againstNormal(days, s.get, date);
      if (v == null || !w) continue;
      const unit = s.unit ? ` ${s.unit}` : '';
      signals.push({
        label: s.label,
        text: `${v.toFixed(s.dp)}${unit}`,
        usual: `${w.lo.toFixed(s.dp)}–${w.hi.toFixed(s.dp)}`,
        where: w.where,
        good: w.where === (s.better === 'high' ? 'high' : 'low'),
      });
    }
    if (signals.length >= 3) return { date, signals, outside: signals.filter((s) => s.where !== 'usual') };
  }
  return null;
}
