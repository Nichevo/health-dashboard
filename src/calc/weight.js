import { addDays, daysBetween, isoToSerial, weekStart } from '../data/dates';
import { mean } from './stats';
/** Weigh-ins, oldest first. Values outside 40–200 kg are treated as typos and dropped. */
export function weighIns(days, from) {
    const out = [];
    for (const d of days) {
        const kg = d.f.weight;
        if (typeof kg !== 'number' || kg < 40 || kg > 200)
            continue;
        if (from && d.date < from)
            continue;
        out.push({ date: d.date, kg });
    }
    return out;
}
/** Mean of all weigh-ins in the 7 days ending on `end` (inclusive). */
export function windowMean(w, end, days = 7) {
    const start = addDays(end, -(days - 1));
    return mean(w.filter((x) => x.date >= start && x.date <= end).map((x) => x.kg));
}
export function rolling7(w, gapDays = 3) {
    return w.map((x, i) => ({
        date: x.date,
        kg: x.kg,
        avg: windowMean(w, x.date),
        breakBefore: i > 0 && daysBetween(w[i - 1].date, x.date) > gapDays,
    }));
}
export function weightHeadline(w, opts) {
    const latest = w[w.length - 1];
    if (!latest)
        return { avg7: null, avg7Change: null, lostSinceStart: null, toGo: null, goalDate: null };
    const avg7 = windowMean(w, latest.date);
    const prev = windowMean(w, addDays(latest.date, -7));
    const journey = opts.journeyStart ? w.filter((x) => x.date >= opts.journeyStart) : w;
    const first = journey[0];
    const toGo = opts.goalKg != null ? latest.kg - opts.goalKg : null;
    let goalDate = null;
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
];
/** BMI categories as chart zones, coloured from healthy (green) to obese (red). */
export const BMI_ZONES = BMI_BANDS.map((b, i) => ({
    from: b.from,
    to: BMI_BANDS[i + 1]?.from ?? 100,
    label: b.name,
    kind: ['under', 'healthy', 'over', 'obese1', 'obese2', 'obese3'][i],
}));
export const bmi = (kg, heightM) => kg / (heightM * heightM);
export function bmiBand(value) {
    let band = BMI_BANDS[0];
    for (const b of BMI_BANDS)
        if (value >= b.from)
            band = b;
    return band;
}
/** Monday-start weekly averages; weeks without a weigh-in are left out. */
export function bmiWeekly(w, heightM) {
    const by = new Map();
    for (const x of w) {
        const k = weekStart(x.date);
        by.set(k, [...(by.get(k) ?? []), x.kg]);
    }
    return [...by.entries()]
        .sort(([a], [b]) => isoToSerial(a) - isoToSerial(b))
        .map(([week, kgs]) => {
        const kg = mean(kgs);
        return { week, kg, bmi: bmi(kg, heightM), count: kgs.length };
    });
}
export function bmiHeadline(weeks, heightM, latestKg) {
    const latest = weeks[weeks.length - 1];
    if (!latest)
        return { change4w: null, toNextBand: null, toHealthy: null };
    const earlier = [...weeks].reverse().find((x) => daysBetween(x.week, latest.week) >= 28);
    const band = bmiBand(latest.bmi);
    const kgNow = latestKg ?? latest.kg;
    const i = BMI_BANDS.findIndex((b) => b.name === band.name);
    let toNextBand = null;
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
