import { addDays, daysBetween } from '../data/dates';
import { mean, median } from './stats';
/** Puts each day's drinks on a journey's days (where drinks were logged). */
export function withDrinks(j, drinks) {
    return { ...j, days: j.days.map((d) => {
            const x = drinks.get(d.date);
            return x ? { ...d, drinksMl: x.total, caffeine: x.caffeine, alcohol: x.alcohol } : d;
        }) };
}
const okHr = (v) => (v != null && v >= 35 && v <= 120 ? v : null);
const okKg = (v) => (v != null && v >= 40 && v <= 200 ? v : null);
export function fromTracking(days, start, name = 'Now') {
    const n = (v) => (typeof v === 'number' ? v : null);
    return {
        name,
        start,
        current: true,
        days: days
            .filter((d) => d.date >= start)
            .map((d) => ({
            date: d.date, weight: okKg(n(d.f.weight)), calories: n(d.f.calories), carbs: n(d.f.carbs), ketosis: n(d.f.ketosis), fastHours: n(d.f.fastHours),
            inBed: n(d.f['oura.inBedHours']), asleep: n(d.f['oura.sleepHours']), lowestHr: n(d.f['oura.lowestHr']), morningHr: null,
            bpSys: n(d.f.bpAmSys), bpDia: n(d.f.bpAmDia),
        })),
    };
}
export function fromHistory(rows, night = () => undefined) {
    const by = new Map();
    for (const r of rows)
        by.set(r.journey, [...(by.get(r.journey) ?? []), r]);
    return [...by.entries()]
        .map(([name, ds]) => ({
        name,
        start: ds[0].date,
        current: false,
        days: ds.map((d) => {
            const o = night(d.date);
            const fromApp = d.inBed != null || d.asleep != null || d.morningHr != null;
            return {
                date: d.date, weight: okKg(d.weight), calories: d.calories, carbs: d.carbs, ketosis: d.ketosis, fastHours: d.fastHours,
                // A row's own sleep-app values win; Oura fills in only when the row has none.
                inBed: d.inBed ?? (fromApp ? null : o?.inBed ?? null),
                asleep: d.asleep ?? (fromApp ? null : o?.asleep ?? null),
                lowestHr: fromApp ? null : o?.lowestHr ?? null,
                morningHr: okHr(d.morningHr),
                bpSys: d.bpSys, bpDia: d.bpDia,
            };
        }),
    }))
        .sort((a, b) => (a.start < b.start ? 1 : -1));
}
/** Average of the weigh-ins on days 0–2, or the first weigh-in in the first week. */
export function baseline(j) {
    const early = j.days.filter((d) => d.weight != null && daysBetween(j.start, d.date) <= 2).map((d) => d.weight);
    if (early.length)
        return mean(early);
    return j.days.find((d) => d.weight != null && daysBetween(j.start, d.date) <= 7)?.weight ?? null;
}
/** Change from baseline by day since start. */
export function byDay(j, maxDay = 84) {
    const b = baseline(j);
    if (b == null)
        return [];
    return j.days
        .filter((d) => d.weight != null && d.date >= j.start)
        .map((d) => ({ x: daysBetween(j.start, d.date), y: d.weight - b }))
        .filter((p) => p.x <= maxDay);
}
/** Change from the first week's average, by week since start. */
export function byWeek(j, maxWeek = 80) {
    const weeks = new Map();
    for (const d of j.days) {
        if (d.weight == null || d.date < j.start)
            continue;
        const w = Math.floor(daysBetween(j.start, d.date) / 7);
        if (w > maxWeek)
            continue;
        weeks.set(w, [...(weeks.get(w) ?? []), d.weight]);
    }
    const first = weeks.get(0) ? mean(weeks.get(0)) : null;
    if (first == null)
        return [];
    return [...weeks.entries()].sort(([a], [b]) => a - b).map(([x, v]) => ({ x, y: mean(v) - first }));
}
/** Each journey's change at day N (latest weigh-in on or before start + N). */
export function atDay(j, n) {
    const b = baseline(j);
    if (b == null)
        return null;
    const cut = addDays(j.start, n);
    const w = j.days.filter((d) => d.weight != null && d.date <= cut);
    return w.length ? w[w.length - 1].weight - b : null;
}
/** Plain summaries of a stretch of days; food figures use days with 500+ kcal logged. */
export function habits(days) {
    const logged = days.filter((d) => d.calories != null && d.calories >= 500);
    const nums = (xs) => xs.filter((v) => v != null);
    const alc = nums(days.map((d) => d.alcohol ?? null));
    const w = days.filter((d) => d.weight != null);
    let weeklyChange = null;
    if (w.length >= 13) {
        const span = daysBetween(w[0].date, w[w.length - 1].date);
        const first = mean(w.filter((d) => daysBetween(w[0].date, d.date) < 7).map((d) => d.weight));
        const last = mean(w.filter((d) => daysBetween(d.date, w[w.length - 1].date) < 7).map((d) => d.weight));
        if (span >= 14 && first != null && last != null)
            weeklyChange = ((last - first) / (span - 6)) * 7;
    }
    return {
        carbs: mean(nums(logged.map((d) => d.carbs))),
        ketosis: mean(nums(days.map((d) => d.ketosis))),
        medianFast: median(nums(days.map((d) => d.fastHours))),
        calories: mean(nums(logged.map((d) => d.calories))),
        weeklyChange,
        drinksMl: mean(nums(days.map((d) => d.drinksMl ?? null))),
        caffeine: mean(nums(days.map((d) => d.caffeine ?? null))),
        alcoholDays: alc.length >= 7 ? (alc.filter((v) => v > 0).length / alc.length) * 7 : null,
    };
}
export function firstMonths(j, months = 6) {
    const end = addDays(j.start, Math.round(months * 30.4) - 1);
    return j.days.filter((d) => d.date >= j.start && d.date <= end);
}
export function lastDays(j, today, n = 28) {
    const from = addDays(today, -(n - 1));
    return j.days.filter((d) => d.date >= from && d.date <= today);
}
/** Weekly average of one sleep or heart value, by week since the start. */
export function nightWeeks(j, key, maxWeek = 12) {
    const weeks = new Map();
    for (const d of j.days) {
        const v = d[key];
        if (v == null || d.date < j.start)
            continue;
        const w = Math.floor(daysBetween(j.start, d.date) / 7);
        if (w >= maxWeek)
            continue;
        weeks.set(w, [...(weeks.get(w) ?? []), v]);
    }
    // A week needs 3 nights to count.
    return [...weeks.entries()].filter(([, v]) => v.length >= 3).sort(([a], [b]) => a - b).map(([x, v]) => ({ x, y: mean(v) }));
}
/** Averages over a stretch of days; BP needs 3 readings and the rest 7 nights, or it shows as missing. */
export function nightSummary(days) {
    const keys = ['inBed', 'asleep', 'lowestHr', 'morningHr', 'bpSys', 'bpDia'];
    const n = {};
    const out = { n };
    for (const k of keys) {
        const xs = days.map((d) => d[k]).filter((v) => v != null);
        n[k] = xs.length;
        out[k] = xs.length >= (k === 'bpSys' || k === 'bpDia' ? 3 : 7) ? mean(xs) : null;
    }
    return out;
}
export function firstWeeks(j, weeks = 12) {
    const end = addDays(j.start, weeks * 7 - 1);
    return j.days.filter((d) => d.date >= j.start && d.date <= end);
}
