import { addDays, daysBetween } from '../data/dates';
import { habitOn, habitSeries, outcomeOf, readEffect } from './findings';
// Planned experiments: which days are "on", how well the plan was followed,
// and what the outcomes did. Days count by what you actually did (from your
// logs), so a missed on-day is read as an off-day rather than thrown away.
// The experiment's weeks are their own period, pooled with your history.
export const endOf = (e) => addDays(e.start, e.weeks * 7 - 1);
/** A small, stable hash so random schedules are the same on every device. */
function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++)
        h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}
/** Whether the plan says to do the habit on a date (null outside the experiment). */
export function planOn(e, date) {
    if (date < e.start || date > endOf(e))
        return null;
    const n = daysBetween(e.start, date);
    if (e.schedule === 'alternate')
        return n % 2 === 0;
    const week = Math.floor(n / 7);
    if (e.schedule === 'weeks')
        return week % 2 === 0;
    // Random, evened out: each week has 4 on-days then 3 the next, in a shuffled order.
    const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => hash(`${e.id}:${week}:${a}`) - hash(`${e.id}:${week}:${b}`));
    return order.indexOf(n % 7) < (week % 2 === 0 ? 4 : 3);
}
export function progress(e, byDate, today) {
    const end = endOf(e);
    const last = end < today ? end : addDays(today, -1);
    let followed = 0, missed = 0, unknown = 0, onDays = 0, offDays = 0, days = 0;
    for (let d = e.start; d <= last; d = addDays(d, 1)) {
        days++;
        const did = habitOn(byDate.get(d), e.source, e.rule, e.value);
        if (did == null) {
            unknown++;
            continue;
        }
        if (did)
            onDays++;
        else
            offDays++;
        if (did === planOn(e, d))
            followed++;
        else
            missed++;
    }
    return {
        days, total: e.weeks * 7, followed, missed, unknown, onDays, offDays,
        today: planOn(e, today), doneToday: habitOn(byDate.get(today), e.source, e.rule, e.value),
        finished: end < today || /done|stopped/i.test(e.status),
    };
}
export const habitOf = (e) => ({ source: e.source, rule: e.rule || 'marked', value: e.value, name: e.habitName, phrase: e.habitName.toLowerCase() });
/** Each outcome against the habit, with the experiment's weeks as their own period. */
export function readExperiment(e, p, today) {
    const h = habitOf(e);
    const on = habitSeries(p.dates, p.byDate, h);
    const end = endOf(e);
    const window = { start: e.start, end: end < today ? end : addDays(today, -1) };
    return e.outcomes.map((id) => {
        if (!outcomeOf(p, id))
            return { outcome: id, effect: null, own: null };
        const effect = window.end >= window.start ? readEffect(p, h, id, on, [window]) : null;
        return { outcome: id, effect, own: effect?.eras.find((x) => x.label === 'Focused test') ?? null };
    });
}
