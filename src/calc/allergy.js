import { addDays } from '../data/dates';
import { splitKey } from '../data/checkins';
// Allergy days from the check-ins: one level a day (the worst part of the day
// answered), the symptoms ticked, and whether an antihistamine was taken.
export const ALLERGY_WORDS = ['None', 'Mild', 'Moderate', 'Bad'];
/** The day's allergy level: the worst of whichever parts of the day answered it. */
export function allergyLevel(c) {
    let out = null;
    for (const [k, v] of Object.entries(c.values))
        if (splitKey(k).key === 'allergy' && (out == null || v > out))
            out = v;
    return out;
}
const isAnti = (name) => /antihist/i.test(name);
/** Whether an antihistamine was ticked that day, in Tracking or the Supplement log. */
export function antihistamineOn(day, log, date) {
    if (day && Object.entries(day.supps).some(([k, v]) => v && isAnti(k)))
        return true;
    return log.some((t) => t.date === date && isAnti(t.name));
}
/** Every day from `from` to `to`, oldest first. */
export function allergyDays(checkins, byDate, log, from, to) {
    const by = new Map(checkins.map((c) => [c.date, c]));
    const out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
        const c = by.get(d);
        out.push({ date: d, level: c ? allergyLevel(c) : null, symptoms: c?.symptoms ?? [], antihistamine: antihistamineOn(byDate.get(d), log, d) });
    }
    return out;
}
export function summarise(days) {
    const answered = days.filter((d) => d.level != null);
    const counts = new Map();
    for (const d of answered)
        if ((d.level ?? 0) > 0)
            for (const s of d.symptoms)
                counts.set(s, (counts.get(s) ?? 0) + 1);
    const anti = answered.filter((d) => d.antihistamine);
    return {
        answered: answered.length,
        allergyDays: answered.filter((d) => (d.level ?? 0) >= 1).length,
        antihistamineDays: days.filter((d) => d.antihistamine).length,
        antiStill: anti.filter((d) => (d.level ?? 0) >= 1).length,
        antiClear: anti.filter((d) => d.level === 0).length,
        symptoms: [...counts].map(([name, n]) => ({ name, days: n })).sort((a, b) => b.days - a.days),
    };
}
/** Allergy days and answered days per calendar month, last `n` months up to `today`. */
export function byMonth(days, today, n = 12) {
    const out = [];
    const [y, m] = today.split('-').map(Number);
    for (let i = n - 1; i >= 0; i--) {
        const dt = new Date(Date.UTC(y, m - 1 - i, 1));
        const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        const inMonth = days.filter((d) => d.date.startsWith(key) && d.level != null);
        out.push({ month: key, allergy: inMonth.filter((d) => (d.level ?? 0) >= 1).length, answered: inMonth.length });
    }
    return out;
}
