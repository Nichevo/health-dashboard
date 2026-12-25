import { addDays, type IsoDate } from '../data/dates';
import { splitKey, type CheckIn } from '../data/checkins';
import type { DayRow } from '../data/tracking';
import type { SuppTake } from '../data/supplements';

// Allergy days from the check-ins: one level a day (the worst part of the day
// answered), the symptoms ticked, and whether an antihistamine was taken.

export const ALLERGY_WORDS = ['None', 'Mild', 'Moderate', 'Bad'];

export interface AllergyDay {
  date: IsoDate;
  /** 0 none to 3 bad; null when not asked that day. */
  level: number | null;
  symptoms: string[];
  antihistamine: boolean;
}

/** The day's allergy level: the worst of whichever parts of the day answered it. */
export function allergyLevel(c: Pick<CheckIn, 'values'>): number | null {
  let out: number | null = null;
  for (const [k, v] of Object.entries(c.values)) if (splitKey(k).key === 'allergy' && (out == null || v > out)) out = v;
  return out;
}

/** Days with symptoms earlier on and an evening answer, and how many of those were clear by then. */
export function clearedByEvening(checkins: Pick<CheckIn, 'date' | 'values'>[], from: IsoDate, to: IsoDate): { days: number; cleared: number } {
  let days = 0;
  let cleared = 0;
  for (const { date, values } of checkins) {
    const evening = values.allergy_evening;
    const earlier = Math.max(values.allergy ?? 0, values.allergy_mid_morning ?? 0, values.allergy_midday ?? 0);
    if (date < from || date > to || evening == null || earlier < 1) continue;
    days++;
    if (evening === 0) cleared++;
  }
  return { days, cleared };
}

const isAnti = (name: string) => /antihist/i.test(name);

/** Whether an antihistamine was ticked that day, in Tracking or the Supplement log. */
export function antihistamineOn(day: DayRow | undefined, log: SuppTake[], date: IsoDate): boolean {
  if (day && Object.entries(day.supps).some(([k, v]) => v && isAnti(k))) return true;
  return log.some((t) => t.date === date && isAnti(t.name));
}

/** Every day from `from` to `to`, oldest first. */
export function allergyDays(checkins: CheckIn[], byDate: Map<IsoDate, DayRow>, log: SuppTake[], from: IsoDate, to: IsoDate): AllergyDay[] {
  const by = new Map(checkins.map((c) => [c.date, c]));
  const out: AllergyDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const c = by.get(d);
    out.push({ date: d, level: c ? allergyLevel(c) : null, symptoms: c?.symptoms ?? [], antihistamine: antihistamineOn(byDate.get(d), log, d) });
  }
  return out;
}

export interface AllergySummary {
  answered: number;
  /** Mild or worse. */
  allergyDays: number;
  antihistamineDays: number;
  /** Antihistamine days that still had symptoms (Mild or worse), and those that were clear. */
  antiStill: number;
  antiClear: number;
  symptoms: { name: string; days: number }[];
}

export function summarise(days: AllergyDay[]): AllergySummary {
  const answered = days.filter((d) => d.level != null);
  const counts = new Map<string, number>();
  for (const d of answered) if ((d.level ?? 0) > 0) for (const s of d.symptoms) counts.set(s, (counts.get(s) ?? 0) + 1);
  const anti = answered.filter((d) => d.antihistamine);
  return {
    answered: answered.length,
    allergyDays: answered.filter((d) => (d.level ?? 0) >= 1).length,
    antihistamineDays: days.filter((d) => d.antihistamine).length,
    antiStill: anti.filter((d) => (d.level ?? 0) >= 1).length,
    antiClear: anti.filter((d) => d.level === 0).length,
    symptoms: [...counts].map(([name, n]) => ({ name, days: n })).sort((a, b) => b.days - a.days),
  };
}

/** Allergy days and answered days per calendar month, last `n` months up to `today`. */
export function byMonth(days: AllergyDay[], today: IsoDate, n = 12): { month: string; allergy: number; answered: number }[] {
  const out: { month: string; allergy: number; answered: number }[] = [];
  const [y, m] = today.split('-').map(Number);
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const inMonth = days.filter((d) => d.date.startsWith(key) && d.level != null);
    out.push({ month: key, allergy: inMonth.filter((d) => (d.level ?? 0) >= 1).length, answered: inMonth.length });
  }
  return out;
}
