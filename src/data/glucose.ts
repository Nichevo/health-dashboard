import type { IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';

// The "Ottai Glucose" tab: one row per day from the CGM reports, found by
// header name. Only daily figures and meal pre/peak readings, not every
// reading, so overnight curves and time back to baseline aren't possible.

export const GLUCOSE_TAB = 'Ottai Glucose';
export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;
export type Meal = (typeof MEALS)[number];

export interface GlucoseDay {
  date: IsoDate;
  sensor: string;
  sensorDay: number | null;
  /** Warm-up, Full or Partial. Only Full days are compared. */
  dayType: string;
  full: boolean;
  avg: number | null;
  high: number | null;
  low: number | null;
  /** Percent of the day, 0–100. */
  inRange: number | null;
  above: number | null;
  below: number | null;
  meals: Partial<Record<Meal, { pre: number | null; peak: number | null; rise: number | null }>>;
  note: string;
  carbs: number | null;
}

/** "92.5%", 92.5 or 0.925 → 92.5. */
export function pct(v: unknown): number | null {
  if (typeof v === 'string' && v.trim().endsWith('%')) return toNum(v.trim().slice(0, -1));
  const n = toNum(v);
  if (n == null) return null;
  return n <= 1 ? n * 100 : n;
}

const okMmol = (n: number | null) => (n != null && n > 1 && n < 30 ? n : null);

export function parseGlucose(rows: unknown[][]): GlucoseDay[] {
  const t = readTable(rows);
  const out: GlucoseDay[] = [];
  for (const get of t.rows) {
    const date = toDate(get('Date'));
    if (!date) continue;
    const n = (h: string) => okMmol(toNum(get(h)));
    const meals: GlucoseDay['meals'] = {};
    for (const m of MEALS) {
      const pre = n(`${m} pre-meal`);
      const peak = n(`${m} peak`);
      if (pre != null || peak != null) meals[m] = { pre, peak, rise: pre != null && peak != null ? peak - pre : null };
    }
    const dayType = String(get('Day type') ?? '').trim();
    out.push({
      date,
      sensor: String(get('Sensor') ?? '').trim(),
      sensorDay: toNum(get('Sensor day')),
      dayType,
      full: dayType.toLowerCase() === 'full',
      avg: n('Average (mmol/L)') ?? n('Average'),
      high: n('Highest (mmol/L)') ?? n('Highest'),
      low: n('Lowest (mmol/L)') ?? n('Lowest'),
      inRange: pct(get('In range 3.9–7.8') ?? get('In range')),
      above: pct(get('Above 7.8')),
      below: pct(get('Below 3.9')),
      meals,
      note: String(get('Notes') ?? '').trim(),
      carbs: toNum(get('Carbs')),
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
