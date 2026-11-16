import { addDays, daysBetween, isoToSerial, weekStart, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { mean } from './stats';

export interface WeighIn {
  date: IsoDate;
  kg: number;
}

/** Weigh-ins, oldest first. Values outside 40–200 kg are treated as typos and dropped. */
export function weighIns(days: DayRow[], from?: IsoDate): WeighIn[] {
  const out: WeighIn[] = [];
  for (const d of days) {
    const kg = d.f.weight;
    if (typeof kg !== 'number' || kg < 40 || kg > 200) continue;
    if (from && d.date < from) continue;
    out.push({ date: d.date, kg });
  }
  return out;
}

/** Mean of all weigh-ins in the 7 days ending on `end` (inclusive). */
export function windowMean(w: WeighIn[], end: IsoDate, days = 7): number | null {
  const start = addDays(end, -(days - 1));
  return mean(w.filter((x) => x.date >= start && x.date <= end).map((x) => x.kg));
}

export interface RollingPoint {
  date: IsoDate;
  kg: number;
  avg: number;
  /** True when more than `gapDays` passed since the previous weigh-in: the line breaks here. */
  breakBefore: boolean;
}

export function rolling7(w: WeighIn[], gapDays = 3): RollingPoint[] {
  return w.map((x, i) => ({
    date: x.date,
    kg: x.kg,
    avg: windowMean(w, x.date)!,
    breakBefore: i > 0 && daysBetween(w[i - 1].date, x.date) > gapDays,
  }));
}

export interface WeightHeadline {
  latest?: WeighIn;
  avg7: number | null;
  avg7Change: number | null;
  first?: WeighIn;
  lostSinceStart: number | null;
  toGo: number | null;
  goalDate: IsoDate | null | 'reached';
}

export function weightHeadline(w: WeighIn[], opts: { goalKg?: number; paceKgPerWeek: number; journeyStart?: IsoDate }): WeightHeadline {
  const latest = w[w.length - 1];
  if (!latest) return { avg7: null, avg7Change: null, lostSinceStart: null, toGo: null, goalDate: null };
  const avg7 = windowMean(w, latest.date);
  const prev = windowMean(w, addDays(latest.date, -7));
  const journey = opts.journeyStart ? w.filter((x) => x.date >= opts.journeyStart!) : w;
  const first = journey[0];
  const toGo = opts.goalKg != null ? latest.kg - opts.goalKg : null;
  let goalDate: WeightHeadline['goalDate'] = null;
  if (toGo != null) {
    goalDate = toGo <= 0 ? 'reached' : opts.paceKgPerWeek > 0 ? addDays(latest.date, Math.ceil((toGo / opts.paceKgPerWeek) * 7)) : null;
  }
  return {
    latest,
    avg7,
    avg7Change: avg7 != null && prev != null ? avg7 - prev : null,
    first,
    lostSinceStart: first ? first.kg - latest.kg : null,
    toGo,
    goalDate,
  };
}

// ---- BMI ----

export const BMI_BANDS = [
  { name: 'Underweight', from: 0 },
  { name: 'Healthy', from: 18.5 },
  { name: 'Overweight', from: 25 },
  { name: 'Obese I', from: 30 },
  { name: 'Obese II', from: 35 },
  { name: 'Obese III', from: 40 },
] as const;

/** BMI categories as chart zones, coloured from healthy (green) to obese (red). */
export const BMI_ZONES = BMI_BANDS.map((b, i) => ({
  from: b.from,
  to: BMI_BANDS[i + 1]?.from ?? 100,
  label: b.name,
  kind: ['under', 'healthy', 'over', 'obese1', 'obese2', 'obese3'][i],
}));

export const bmi = (kg: number, heightM: number) => kg / (heightM * heightM);

export function bmiBand(value: number) {
  let band: (typeof BMI_BANDS)[number] = BMI_BANDS[0];
  for (const b of BMI_BANDS) if (value >= b.from) band = b;
  return band;
}

export interface BmiWeek {
  week: IsoDate;
  kg: number;
  bmi: number;
  count: number;
}

/** Monday-start weekly averages; weeks without a weigh-in are left out. */
export function bmiWeekly(w: WeighIn[], heightM: number): BmiWeek[] {
  const by = new Map<IsoDate, number[]>();
  for (const x of w) {
    const k = weekStart(x.date);
    by.set(k, [...(by.get(k) ?? []), x.kg]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => isoToSerial(a) - isoToSerial(b))
    .map(([week, kgs]) => {
      const kg = mean(kgs)!;
      return { week, kg, bmi: bmi(kg, heightM), count: kgs.length };
    });
}

export interface BmiHeadline {
  latest?: BmiWeek;
  band?: string;
  change4w: number | null;
  /** kg to drop to reach the band below (null if already healthy or lower). */
  toNextBand: { kg: number; band: string } | null;
  toHealthy: number | null;
}

export function bmiHeadline(weeks: BmiWeek[], heightM: number, latestKg?: number): BmiHeadline {
  const latest = weeks[weeks.length - 1];
  if (!latest) return { change4w: null, toNextBand: null, toHealthy: null };
  const earlier = [...weeks].reverse().find((x) => daysBetween(x.week, latest.week) >= 28);
  const band = bmiBand(latest.bmi);
  const kgNow = latestKg ?? latest.kg;
  const i = BMI_BANDS.findIndex((b) => b.name === band.name);
  let toNextBand: BmiHeadline['toNextBand'] = null;
  if (i >= 2) {
    const floorKg = band.from * heightM * heightM;
    toNextBand = { kg: kgNow - floorKg + 0.1, band: BMI_BANDS[i - 1].name };
  }
  const healthyKg = 25 * heightM * heightM;
  return {
    latest,
    band: band.name,
    change4w: earlier ? latest.bmi - earlier.bmi : null,
    toNextBand,
    toHealthy: kgNow >= healthyKg ? kgNow - healthyKg + 0.1 : null,
  };
}
