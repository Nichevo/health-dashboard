import { addDays, todayIso, weekStart } from '../data/dates';
import { nightAfter } from './food';
import { caffeineLeft, groupOfDrink, toMinutes } from '../data/drinks';
// Drinks for one day, for the Track card, Today and the side menu.
export function drinksOn(model, date) {
    return model.food.drinks.filter((d) => d.date === date);
}
/** Totals for one day: ml, caffeine, alcohol and caffeine left at bedtime. */
export function dayDrinks(model, date) {
    const list = drinksOn(model, date);
    const r = model.settings.drinks;
    const total = list.reduce((a, d) => a + d.ml, 0);
    const caffeine = list.reduce((a, d) => a + (d.caffeine ?? 0), 0);
    const alcohol = Math.round(list.reduce((a, d) => a + (d.alcohol ?? 0), 0) * 10) / 10;
    const bed = toMinutes(r.bedtime) ?? 22 * 60 + 30;
    const atBed = caffeineLeft(list.map((d) => ({ time: d.time, caffeine: d.caffeine ?? 0 })), bed);
    const lastCoffee = list.filter((d) => groupOfDrink(d.name) === 'Coffee' && (d.caffeine ?? 0) > 5).map((d) => d.time ?? '').sort().pop() ?? null;
    return { list, total, caffeine, alcohol, atBed, lastCoffee, goal: r.goalMl };
}
/** The coffee cut-off reminder, from 2 hours before it until you stop. */
export function coffeeNudge(model, nowMin) {
    const r = model.settings.drinks;
    const cut = toMinutes(r.cutoff);
    if (cut == null || nowMin < cut - 120 || nowMin >= cut)
        return null;
    const day = dayDrinks(model, todayIso());
    if (!day.lastCoffee)
        return null;
    const left = cut - nowMin;
    return `Last coffee by ${r.cutoff}, ${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60 ? `${left % 60} min` : ''}`.trim() : `${left} min`} from now.`;
}
/** Simple caffeine left now, for the side menu. */
export function caffeineNow(model) {
    const day = dayDrinks(model, todayIso());
    const now = new Date();
    return caffeineLeft(day.list.map((d) => ({ time: d.time, caffeine: d.caffeine ?? 0 })), now.getHours() * 60 + now.getMinutes());
}
const avg = (xs) => {
    const v = xs.filter((x) => typeof x === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
function nights(days, oura, label) {
    const o = days.map((d) => nightAfter(oura, d.date)).filter((x) => !!x && x.sleepScore != null);
    return { label, nights: o.length, sleep: avg(o.map((x) => x.sleepScore)), latency: avg(o.map((x) => x.latencyMin)), hrv: avg(o.map((x) => x.hrv)) };
}
/** That night's sleep by how much caffeine the day had. */
export function caffeineNights(days, oura, from) {
    const ds = [...days.values()].filter((d) => d.date >= from);
    return [
        nights(ds.filter((d) => d.caffeine < 250), oura, 'Under 250 mg'),
        nights(ds.filter((d) => d.caffeine >= 250 && d.caffeine < 450), oura, '250–450 mg'),
        nights(ds.filter((d) => d.caffeine >= 450), oura, '450 mg or more'),
    ];
}
/** That night's sleep after a day with and without alcohol. */
export function alcoholNights(days, oura, from) {
    const ds = [...days.values()].filter((d) => d.date >= from);
    return [
        nights(ds.filter((d) => d.alcohol === 0), oura, 'No alcohol'),
        nights(ds.filter((d) => d.alcohol > 0 && d.alcohol < 2), oura, 'Under 2 standard drinks'),
        nights(ds.filter((d) => d.alcohol >= 2), oura, '2 or more'),
    ];
}
/** Each day of the last n (today last) with its total, for the goal chart. */
export function lastDays(days, today, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
        const date = addDays(today, -i);
        const d = days.get(date);
        out.push({ date, total: d ? d.total : null, caffeine: d ? d.caffeine : null, alcohol: d ? d.alcohol : null });
    }
    return out;
}
/**
 * Caffeine and alcohol over time, by day or by week, from `from` on ('' for
 * all). Only days with drinks logged count.
 */
export function drinkTrend(days, byDate, from, weekly) {
    const by = new Map();
    for (const d of days.values()) {
        if (from && d.date < from)
            continue;
        const k = weekly ? weekStart(d.date) : d.date;
        by.set(k, [...(by.get(k) ?? []), d]);
    }
    return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, ds]) => {
        const beds = ds.map((d) => byDate.get(d.date)?.f['drink.caffeineBed']).filter((v) => typeof v === 'number');
        return {
            date,
            days: ds.length,
            caffeine: Math.round(ds.reduce((a, d) => a + d.caffeine, 0) / ds.length),
            atBed: beds.length ? Math.round(beds.reduce((a, b) => a + b, 0) / beds.length) : null,
            alcohol: Math.round(ds.reduce((a, d) => a + d.alcohol, 0) * 10) / 10,
            alcoholDays: ds.filter((d) => d.alcohol > 0).length,
        };
    });
}
