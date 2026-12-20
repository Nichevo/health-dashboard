// "Why was this day like this?": when a body signal lands outside your usual
// range, the habits your findings say move it, checked against what you
// actually did. Only findings that are Worth acting on or Real but small are
// used, each with its usual size, so the sum is an honest "explained" part;
// whatever is left over is said plainly as not explained.
import { addDays } from '../data/dates';
import { habitSeries, laggedSeries } from './findings';
import { lagOf } from './evidence';
/** Day view rows that findings read, and the outcome id plus how far before the day the habit sits. */
export const EXPLAINABLE = {
    'Sleep score': { outcome: 'sleep_score_night', back: 1 },
    Asleep: { outcome: 'sleep_hours_night', back: 1 },
    'Overnight HRV': { outcome: 'hrv_night', back: 1 },
    'Lowest heart rate': { outcome: 'lowest_hr_night', back: 1 },
    Readiness: { outcome: 'readiness_next', back: 1 },
    'Daytime heart rate': { outcome: 'daytime_hr_same', back: 0 },
};
/** Whether the habit counted on the day it's read for (with the finding's lag), from the habit day's point of view. */
function habitAt(byDate, f, habitDay) {
    const lag = lagOf(f);
    if (!lag)
        return habitSeries([habitDay], byDate, f.habit)[0];
    const dates = Array.from({ length: lag + 1 }, (_, i) => addDays(habitDay, i - lag));
    return laggedSeries(habitSeries(dates, byDate, f.habit), lag)[lag];
}
export function explainDay(rows, findings, byDate, date) {
    const out = [];
    for (const r of rows) {
        const m = EXPLAINABLE[r.label];
        if (!m || r.value == null || !r.usual || !r.where || r.where === 'usual')
            continue;
        const usualMid = (r.usual.lo + r.usual.hi) / 2;
        const off = r.value - usualMid;
        const habitDay = addDays(date, -m.back);
        const reasons = [];
        const seen = new Set();
        for (const f of findings) {
            if (f.outcome !== m.outcome || (f.group !== 'confirmed' && f.group !== 'small'))
                continue;
            if (f.kind !== 'daily' && f.kind !== 'later' && f.kind !== 'body')
                continue;
            if (seen.has(f.habit.name))
                continue;
            const on = habitAt(byDate, f, habitDay);
            if (on == null)
                continue;
            seen.add(f.habit.name);
            if (on)
                reasons.push({ key: f.key, text: f.habit.name, gap: f.gap, sameWay: Math.sign(f.gap) === Math.sign(off), done: true, helps: f.helps });
            else if ((f.gap > 0) === (off < 0)) {
                // A habit that would have pushed the other way, and you didn't do it.
                reasons.push({ key: f.key, text: `Not done: ${f.habit.name}`, gap: 0, sameWay: true, done: false, helps: f.helps });
            }
        }
        reasons.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
        const explained = reasons.filter((x) => x.done).reduce((a, x) => a + x.gap, 0);
        out.push({ label: r.label, value: r.value, usualMid, off, reasons: reasons.slice(0, 6), explained });
    }
    return out;
}
