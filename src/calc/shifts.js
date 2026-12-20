// Slow changes, good and bad: a lasting step up or down in a body signal,
// the way Apple Health Trends does it. Weekly averages; for each possible
// start in the last 6 months, the weeks since against the 8 weeks before.
// A shift counts when it's large against the usual week-to-week wobble, has
// lasted at least 4 weeks, and the last 3 weeks are all on the new side.
import { addDays, weekStart } from '../data/dates';
export const SHIFT_MEASURES = [
    { id: 'hrv', label: 'Overnight HRV', unit: 'ms', dp: 0, better: 'high', href: '#/trends/heart', get: (d) => d.hrv },
    { id: 'lowestHr', label: 'Lowest heart rate', unit: 'bpm', dp: 0, better: 'low', href: '#/trends/heart', get: (d) => d.lowestHr },
    { id: 'sleepScore', label: 'Sleep score', unit: '', dp: 0, better: 'high', href: '#/trends/sleep', get: (d) => d.sleepScore },
    { id: 'sleepHours', label: 'Time asleep', unit: 'h', dp: 1, better: 'high', href: '#/trends/sleep', get: (d) => (d.sleepMin != null ? d.sleepMin / 60 : null) },
    { id: 'readiness', label: 'Readiness', unit: '', dp: 0, better: 'high', href: '#/trends/heart', get: (d) => d.readiness },
    { id: 'daytimeHr', label: 'Daytime heart rate', unit: 'bpm', dp: 0, better: 'low', href: '#/trends/heart', get: (d) => d.daytimeHr },
    { id: 'steps', label: 'Steps', unit: '', dp: 0, better: 'high', href: '#/trends/activity', get: (d) => d.steps },
];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs) => { const m = mean(xs); return xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1); };
/** Weekly averages (weeks with 4+ days), oldest first, over the last `weeks` weeks to `today`. */
export function weeklyOf(days, today, weeks = 40) {
    const first = addDays(weekStart(today), -7 * (weeks - 1));
    const by = new Map();
    for (const d of days) {
        if (d.v == null || d.date < first || d.date > today)
            continue;
        const w = weekStart(d.date);
        by.set(w, [...(by.get(w) ?? []), d.v]);
    }
    return [...by.entries()].filter(([, vs]) => vs.length >= 4).map(([week, vs]) => ({ week, v: mean(vs) })).sort((a, b) => (a.week < b.week ? -1 : 1));
}
export function findShift(weekly, today, minT = 4) {
    const n = weekly.length;
    let best = null;
    const earliest = addDays(weekStart(today), -26 * 7);
    for (let k = 6; k <= n - 4; k++) {
        if (weekly[k].week < earliest)
            continue;
        const b = weekly.slice(Math.max(0, k - 8), k).map((w) => w.v);
        const a = weekly.slice(k).map((w) => w.v);
        if (b.length < 6)
            continue;
        const sd = Math.sqrt(((b.length - 1) * variance(b) + (a.length - 1) * variance(a)) / (b.length + a.length - 2));
        if (!(sd > 0))
            continue;
        const diff = mean(a) - mean(b);
        const t = diff / (sd * Math.sqrt(1 / b.length + 1 / a.length));
        if (!best || Math.abs(t) > Math.abs(best.t))
            best = { k, before: mean(b), after: mean(a), t };
    }
    if (!best || Math.abs(best.t) < minT)
        return null;
    // Still there: the last 3 weeks are all past the halfway point.
    const mid = (best.before + best.after) / 2;
    const up = best.after > best.before;
    if (!weekly.slice(-3).every((w) => (up ? w.v > mid : w.v < mid)))
        return null;
    // And the latest week is recent.
    if (weekly[n - 1].week < addDays(weekStart(today), -14))
        return null;
    return best;
}
export function slowShifts(days, today, measures = SHIFT_MEASURES) {
    const out = [];
    for (const m of measures) {
        const weekly = weeklyOf(days.map((d) => ({ date: d.date, v: m.get(d) })), today);
        const s = findShift(weekly, today);
        if (!s)
            continue;
        const up = s.after > s.before;
        out.push({ id: m.id, label: m.label, unit: m.unit, dp: m.dp, href: m.href, from: weekly[s.k].week, before: s.before, after: s.after, up, good: up === (m.better === 'high'), weeks: weekly.length - s.k });
    }
    return out.sort((a, b) => (a.from < b.from ? 1 : -1));
}
