import { addDays, todayIso } from '../data/dates';
import { matches } from './testEngine';
import { mean, phi, stdev } from './stats';
import { inflation } from './effect';
import { difference } from './food';
// Event, alert and history tests. Compare tests live in testEngine.ts.
const num = (b, d, k) => {
    const v = b.get(d)?.f[k];
    return typeof v === 'number' ? v : null;
};
const nums = (xs) => xs.filter((v) => typeof v === 'number' && Number.isFinite(v));
export const RECOVERY = [
    {
        id: 'weight_back',
        label: 'Mornings until weight is back to that morning',
        unit: 'mornings',
        back: (b, e, k) => {
            const base = num(b, e, 'weight');
            const v = num(b, addDays(e, k), 'weight');
            return base == null || v == null ? null : v <= base;
        },
    },
    {
        id: 'ketosis_back',
        label: 'Days until Ketosis Level is 4 or more',
        unit: 'days',
        back: (b, e, k) => {
            const v = num(b, addDays(e, k), 'ketosis');
            return v == null ? null : v >= 4;
        },
    },
];
const MAX_DAYS = 7;
export function evaluateEvent(t, byDate, today = todayIso()) {
    const rec = RECOVERY.find((r) => r.id === t.outcome);
    const target = t.daysEachSide && t.daysEachSide < 7 ? t.daysEachSide : 4;
    const events = [];
    if (rec && t.start && t.start <= today) {
        const end = t.end && t.end < today ? t.end : today;
        let busyUntil = '';
        for (let d = t.start; d <= end; d = addDays(d, 1)) {
            if (d <= busyUntil)
                continue; // still recovering from the last one
            if (matches(byDate.get(d), t.testSource, t.testRule, t.testValue) !== true)
                continue;
            if (rec.id === 'weight_back' && num(byDate, d, 'weight') == null)
                continue; // no starting weight
            let days = null;
            let waiting = false;
            for (let k = 1; k <= MAX_DAYS; k++) {
                if (addDays(d, k) > today) {
                    waiting = true;
                    break;
                }
                if (rec.back(byDate, d, k)) {
                    days = k;
                    break;
                }
            }
            events.push({ date: d, days, waiting });
            busyUntil = addDays(d, days ?? MAX_DAYS);
        }
    }
    const done = events.filter((e) => !e.waiting);
    const counted = done.length;
    return {
        events: events.reverse(),
        counted,
        target,
        avgDays: mean(nums(done.map((e) => e.days))),
        notBack: done.filter((e) => e.days == null).length,
        status: !events.length ? 'not_started' : counted >= target ? 'enough' : 'collecting',
    };
}
/** The last 28 full days vs the 28 before. "Rising" means moving the wrong way by the limit or more. */
export function evaluateAlert(t, byDate, today = todayIso()) {
    const key = t.testSource.replace(/^field:/, '');
    const end = addDays(today, -1);
    const series = [];
    for (let i = 55; i >= 0; i--) {
        const d = addDays(end, -i);
        series.push({ date: d, value: num(byDate, d, key) });
    }
    const before = nums(series.slice(0, 28).map((s) => s.value));
    const now = nums(series.slice(28).map((s) => s.value));
    const limit = t.testValue.trim() || '0';
    const pct = limit.endsWith('%');
    const lim = Number(limit.replace('%', '')) || 0;
    const mn = mean(now);
    const mb = mean(before);
    // Weigh-ins and the like are not daily, so 4 readings a side is enough.
    if (now.length < 4 || before.length < 4 || mn == null || mb == null)
        return { state: 'no_data', now: mn, before: mb, change: null, limit, pct, series, sure: null };
    const change = pct ? (mb ? ((mn - mb) / Math.abs(mb)) * 100 : 0) : mn - mb;
    const worse = t.better === 'higher' ? -change : change;
    // Neighbouring days are alike, so two 28-day windows differ more by chance than their day counts suggest.
    const sa = stdev(now) ?? 0;
    const sb = stdev(before) ?? 0;
    const infl = inflation(series.map((_, i) => i >= 28), series.map((x) => x.value));
    const se = Math.sqrt((sa * sa) / now.length + (sb * sb) / before.length) * Math.sqrt(infl);
    const worseRaw = (t.better === 'higher' ? -1 : 1) * (mn - mb);
    const sure = worseRaw > 0 ? (se > 0 ? phi(worseRaw / se) : 1) : null;
    const past = worse >= lim && lim > 0;
    return { state: past ? ((sure ?? 0) >= 0.9 ? 'rising' : 'maybe') : 'quiet', now: mn, before: mb, change, limit, pct, series, sure };
}
export function seasonal(oura) {
    const rows = [];
    for (let m = 1; m <= 12; m++) {
        const ds = oura.filter((d) => Number(d.date.slice(5, 7)) === m && d.sleepScore != null);
        rows.push({ month: m, sleep: mean(nums(ds.map((d) => d.sleepScore))), hrv: mean(nums(ds.map((d) => d.hrv))), stress: mean(nums(ds.map((d) => d.stressMin))), nights: ds.length });
    }
    const dated = oura.filter((d) => d.sleepScore != null);
    return { rows, from: dated[0]?.date ?? null, to: dated[dated.length - 1]?.date ?? null };
}
/** Runs of nights with skin temperature above the threshold; what HR and HRV did in the 3 nights before each. */
export function illness(oura, threshold = 0.5) {
    const by = new Map(oura.map((o) => [o.date, o]));
    const episodes = [];
    for (const o of oura) {
        if (o.tempDev == null || o.tempDev < threshold)
            continue;
        const prev = by.get(addDays(o.date, -1));
        if (prev?.tempDev != null && prev.tempDev >= threshold)
            continue; // only the first night of a run
        const pick = (from, to, k) => mean(nums(Array.from({ length: to - from + 1 }, (_, i) => by.get(addDays(o.date, -(from + i)))?.[k])));
        const hrBefore = pick(1, 3, 'lowestHr');
        const hrBase = pick(4, 31, 'lowestHr');
        const hrvBefore = pick(1, 3, 'hrv');
        const hrvBase = pick(4, 31, 'hrv');
        episodes.push({
            date: o.date,
            temp: o.tempDev,
            hrChange: hrBefore != null && hrBase != null ? hrBefore - hrBase : null,
            hrvChange: hrvBefore != null && hrvBase != null ? hrvBefore - hrvBase : null,
        });
    }
    return { episodes: episodes.reverse(), hrChange: mean(nums(episodes.map((e) => e.hrChange))), hrvChange: mean(nums(episodes.map((e) => e.hrvChange))), threshold };
}
/** A supplement column's days vs other days since it was first marked: skin temperature, restlessness, stress, sleep. */
export function supplementMarkers(days, oura, column) {
    const since = days.find((d) => d.supps[column])?.date ?? null;
    if (!since)
        return { since, taken: 0, not: 0, rows: [] };
    const ds = days.filter((d) => d.date >= since && oura.has(addDays(d.date, 1)));
    const side = (taken) => ds.filter((d) => !!d.supps[column] === taken);
    const night = (d) => oura.get(addDays(d.date, 1));
    const row = (label, v) => {
        const r = difference(nums(side(true).map(v)), nums(side(false).map(v)));
        return { label, taken: r.a, not: r.b, read: r.read };
    };
    return {
        since,
        taken: side(true).length,
        not: side(false).length,
        rows: [
            row('Skin temperature that night (°C)', (d) => night(d)?.tempDev),
            row('Minutes awake that night', (d) => night(d)?.awakeMin),
            row('High-stress minutes that day', (d) => oura.get(d.date)?.stressMin),
            row('Sleep score that night', (d) => night(d)?.sleepScore),
        ],
    };
}
// ---------- retests ----------
const isDone = (t, today) => /done|answered/i.test(t.status) || (!!t.end && t.end < today);
/** Tests whose latest round finished at least `retestAfterDays` ago. */
export function retestsDue(tests, today = todayIso()) {
    const latest = new Map();
    for (const t of tests)
        if (!latest.has(t.name) || latest.get(t.name).round < t.round)
            latest.set(t.name, t);
    const out = [];
    for (const t of latest.values()) {
        if (!t.retestAfterDays || !t.end || !isDone(t, today))
            continue;
        const due = addDays(t.end, t.retestAfterDays);
        if (due <= today)
            out.push({ test: t, dueSince: due });
    }
    return out;
}
