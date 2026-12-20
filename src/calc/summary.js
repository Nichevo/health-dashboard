import { addDays } from '../data/dates';
import { mean } from './stats';
const inWindow = (days, end, n) => {
    const start = addDays(end, -(n - 1));
    return days.filter((d) => d.date >= start && d.date <= end);
};
const nums = (days, key) => days.map((d) => d.f[key]).filter((v) => typeof v === 'number');
/** Fasts count on the day they ended; goal defaults to 18 h. */
export function fastSummary(days, today, goalHours = 18) {
    const fastHours = (d) => {
        if ('fast.hours' in d.f) {
            const merged = d.f['fast.hours'];
            return typeof merged === 'number' && merged > 0 ? merged : null;
        }
        const v = d.f.fastHours;
        // Fast hours may be stored as a duration (fraction of a day) or as hours.
        if (typeof v !== 'number' || v <= 0)
            return null;
        return v < 2 ? v * 24 : v;
    };
    const last7 = inWindow(days, today, 7).map(fastHours).filter((v) => v != null);
    const prev7 = inWindow(days, addDays(today, -7), 7).map(fastHours).filter((v) => v != null);
    const withFast = days.filter((d) => fastHours(d) != null);
    return {
        avg: mean(last7),
        prevAvg: mean(prev7),
        count: last7.length,
        hitGoal: last7.filter((h) => h >= goalHours).length,
        lastDate: withFast[withFast.length - 1]?.date,
    };
}
/** "Logged" days have 500+ kcal; ketosis averages every reading. */
export function foodSummary(days, today, n = 7, minKcal = 500) {
    const w = inWindow(days, today, n);
    const logged = w.filter((d) => typeof d.f.calories === 'number' && d.f.calories >= minKcal);
    return {
        daysLogged: logged.length,
        avgKcal: mean(nums(logged, 'calories')),
        avgCarbs: mean(nums(logged, 'carbs')),
        avgKetosis: mean(nums(w, 'ketosis')),
        avgKetosisPpm: mean(nums(w, 'ketosisPpm')),
    };
}
export function bpSummary(days, today, threshold = { sys: 135, dia: 85 }) {
    const sets = [];
    for (const d of days) {
        for (const [when, s, di, p] of [['morning', 'bpAmSys', 'bpAmDia', 'bpAmPulse'], ['evening', 'bpPmSys', 'bpPmDia', 'bpPmPulse']]) {
            const sys = d.f[s];
            const dia = d.f[di];
            if (typeof sys === 'number' && typeof dia === 'number')
                sets.push({ date: d.date, when, sys, dia, pulse: typeof d.f[p] === 'number' ? d.f[p] : null });
        }
    }
    const start = addDays(today, -6);
    const w = sets.filter((x) => x.date >= start && x.date <= today);
    const sys = mean(w.map((x) => x.sys));
    const dia = mean(w.map((x) => x.dia));
    return {
        sys,
        dia,
        pulse: mean(w.map((x) => x.pulse).filter((v) => v != null)),
        sets: w.length,
        latest: sets[sets.length - 1],
        aboveThreshold: sys == null || dia == null ? null : sys >= threshold.sys || dia >= threshold.dia,
    };
}
/** Today's strength work against target; the target is the latest one set on or before the day. */
export function strengthFor(days, date, defs) {
    const upTo = days.filter((d) => d.date <= date);
    const today = upTo[upTo.length - 1]?.date === date ? upTo[upTo.length - 1] : undefined;
    return defs.map((def) => {
        let target = null;
        for (let i = upTo.length - 1; i >= 0 && target == null; i--)
            target = upTo[i].ex[def.key]?.target ?? null;
        return { ...def, target, actual: today?.ex[def.key]?.actual ?? null };
    });
}
