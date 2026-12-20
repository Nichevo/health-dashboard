import { addDays, weekStart } from '../data/dates';
import { mean } from './stats';
export function bpSets(days) {
    const out = [];
    for (const d of days) {
        for (const [when, s, di, p] of [['morning', 'bpAmSys', 'bpAmDia', 'bpAmPulse'], ['evening', 'bpPmSys', 'bpPmDia', 'bpPmPulse']]) {
            const sys = d.f[s];
            const dia = d.f[di];
            const pulse = d.f[p];
            if (typeof sys === 'number' && typeof dia === 'number')
                out.push({ date: d.date, when, sys, dia, pulse: typeof pulse === 'number' ? pulse : null });
        }
    }
    return out;
}
export function average(sets, limits) {
    const sys = mean(sets.map((s) => s.sys));
    const dia = mean(sets.map((s) => s.dia));
    return {
        sys,
        dia,
        pulse: mean(sets.map((s) => s.pulse).filter((v) => v != null)),
        sets: sets.length,
        over: { sys: sys != null && sys >= limits.sys, dia: dia != null && dia >= limits.dia },
    };
}
/** "Top number", "Bottom number", "Both numbers" or null when under the limit. */
export function overLabel(a) {
    if (a.over.sys && a.over.dia)
        return 'Both numbers';
    if (a.over.sys)
        return 'Top number';
    if (a.over.dia)
        return 'Bottom number';
    return null;
}
const between = (sets, from, to, when) => sets.filter((s) => s.date >= from && s.date <= to && (!when || s.when === when));
// ---------- when to measure ----------
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export const DEFAULT_BP_SCHEDULE = 'Sunday; first full week of the month';
/** Reads the BP schedule setting, e.g. "Sunday; first full week of the month" or "3 a week". */
export function parseBpPlan(setting, perWeekFallback = 3) {
    const t = (setting ?? '').toLowerCase();
    const weekdays = WEEKDAYS.map((d, i) => (new RegExp(`\\b(${d}s?|${d.slice(0, 3)})\\b`).test(t) ? i : -1)).filter((i) => i >= 0);
    const firstWeek = /first/.test(t) && /week/.test(t);
    const n = t.match(/(\d+)\s*(?:x|times|mornings|days)?\s*(?:a|per|each)\s*week/);
    const perWeek = n ? Number(n[1]) : !weekdays.length && !firstWeek ? perWeekFallback : null;
    return { weekdays, firstWeek, perWeek };
}
const dowOf = (d) => (Math.round((Date.parse(d) / 86_400_000)) + 3) % 7; // Monday 0
/** Whether the week starting this Monday is the first full Monday–Sunday week of its month. */
export const isFirstFullWeek = (monday) => Number(monday.slice(8, 10)) <= 7;
/** Whether a morning is planned for a reading (weekday and first-week plans only). */
export function plannedOn(plan, d) {
    if (plan.weekdays.includes(dowOf(d)))
        return true;
    return plan.firstWeek && isFirstFullWeek(weekStart(d));
}
export function planLabel(plan) {
    if (plan.perWeek != null && !plan.weekdays.length && !plan.firstWeek)
        return `${plan.perWeek} mornings a week`;
    const days = plan.weekdays.map((i) => WEEKDAYS[i][0].toUpperCase() + WEEKDAYS[i].slice(1, 3) + 's');
    return [...days, plan.firstWeek ? 'every morning in the first full week of each month' : ''].filter(Boolean).join(', plus ');
}
export function bpSchedule(sets, today, plan) {
    const from = weekStart(today);
    const thisWeek = between(sets, from, today, 'morning');
    const doneToday = thisWeek.some((s) => s.date === today);
    const label = planLabel(plan);
    if (plan.perWeek != null && !plan.weekdays.length && !plan.firstWeek) {
        return { mornings: thisWeek.length, target: plan.perWeek, dueToday: !doneToday && thisWeek.length < plan.perWeek, plan: label };
    }
    const week = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((d) => plannedOn(plan, d));
    const mornings = new Set(thisWeek.filter((s) => week.includes(s.date)).map((s) => s.date)).size;
    let nextDue;
    for (let i = 1; i <= 62 && !nextDue; i++)
        if (plannedOn(plan, addDays(today, i)))
            nextDue = addDays(today, i);
    return { mornings, target: week.length, dueToday: !doneToday && plannedOn(plan, today), plan: label, nextDue };
}
export function bpPage(days, today, opts) {
    const sets = bpSets(days);
    const L = opts.limits;
    const byWeek = new Map();
    for (const s of sets) {
        const w = weekStart(s.date);
        byWeek.set(w, [...(byWeek.get(w) ?? []), s]);
    }
    const weeks = [...byWeek.entries()]
        .sort(([a], [b]) => (a < b ? 1 : -1))
        .map(([week, ws]) => ({
        week,
        morning: average(ws.filter((s) => s.when === 'morning'), L),
        evening: average(ws.filter((s) => s.when === 'evening'), L),
        all: average(ws, L),
    }));
    return {
        latest: sets[sets.length - 1],
        last7: average(between(sets, addDays(today, -6), today), L),
        morning14: average(between(sets, addDays(today, -13), today, 'morning'), L),
        evening14: average(between(sets, addDays(today, -13), today, 'evening'), L),
        baseline: opts.baselineStart && opts.baselineEnd
            ? { ...average(between(sets, opts.baselineStart, opts.baselineEnd), L), start: opts.baselineStart, end: opts.baselineEnd }
            : null,
        weeks,
        schedule: bpSchedule(sets, today, parseBpPlan(opts.schedule, opts.morningsPerWeek)),
    };
}
