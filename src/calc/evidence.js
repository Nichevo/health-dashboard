// The days behind a finding: each day's plain value, split into days with the
// habit and days without (last 12 months), and the same read when the habit
// was 0 to 3 days before, to show when the effect turns up.
import { addDays } from '../data/dates';
import { habitSeries, laggedSeries, outcomeOf, readEffect } from './findings';
/** The lag a finding was read at: "Days later" keys carry ~lagN, the rest are same day. */
export const lagOf = (f) => Number(/~lag(\d)>/.exec(f.key)?.[1] ?? 0);
function onSeries(p, f, lag) {
    const on = habitSeries(p.dates, p.byDate, f.habit);
    return lag ? laggedSeries(on, lag) : on;
}
export function dayDots(p, f, days = 365) {
    const o = outcomeOf(p, f.outcome);
    if (!o)
        return [];
    const on = onSeries(p, f, lagOf(f));
    const from = addDays(p.today, -days);
    const out = [];
    p.dates.forEach((d, i) => {
        const v = o.raw[i];
        const m = on[i];
        if (d < from || v == null || m == null)
            return;
        out.push({ date: d, v, on: m });
    });
    return out;
}
export function lagGaps(p, f, lags = [0, 1, 2, 3]) {
    return lags.map((lag) => {
        const s = onSeries(p, f, lag);
        const e = readEffect(p, f.habit, f.outcome, s);
        return { lag, gap: e?.gap ?? null, sure: e?.sure ?? null, days: e ? e.test : 0 };
    });
}
export function median(xs) {
    if (!xs.length)
        return null;
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
