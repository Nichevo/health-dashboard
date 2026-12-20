import { addDays, daysBetween, weekStart } from '../data/dates';
import { groupOf } from '../data/food';
import { mean, median, stdev } from './stats';
// Phase 3: food, histamine and FODMAP, portions, fasting, drinks and
// supplements. Everything works from the loaded sheet; nothing is hard-coded
// to a date. "Base" is the comparison period from Settings.
/** Days under this many kcal in FatSecret count as part-logged and are left out. */
export const FULL_DAY_KCAL = 900;
const COFFEE = /coffee|flat white|latte|cappuccino|mocha|long black|espresso|americano|macchiato|piccolo/i;
/** Portion groups that count as treats and takeaways (everything but the everyday fats). */
const NOT_TREATS = /cheese|nut|butter|mayo|cream coffee|^other$/i;
export const CREAM_COFFEE = 'Cream coffee';
export const READ_LABEL = { clear: 'Clear', leaning: 'Leaning', none: 'No clear difference', few: 'Too few days' };
const nums = (xs) => xs.filter((v) => typeof v === 'number' && Number.isFinite(v));
const num = (d, k) => (typeof d?.f[k] === 'number' ? d.f[k] : null);
const inRange = (xs, from, to) => xs.filter((x) => x.date >= from && x.date <= to);
export const nightAfter = (oura, d) => oura.get(addDays(d, 1));
/** Difference of two groups' means, with a plain-language read (2 standard errors = clear). */
export function difference(a, b, min = 5) {
    const ma = mean(a);
    const mb = mean(b);
    const n = [a.length, b.length];
    if (a.length < min || b.length < min || ma == null || mb == null)
        return { a: ma, b: mb, diff: ma != null && mb != null ? ma - mb : null, lo: null, hi: null, read: 'few', n };
    const sa = stdev(a) ?? 0;
    const sb = stdev(b) ?? 0;
    const se = Math.sqrt((sa * sa) / a.length + (sb * sb) / b.length);
    const diff = ma - mb;
    const z = se ? Math.abs(diff) / se : 0;
    return { a: ma, b: mb, diff, lo: diff - 1.96 * se, hi: diff + 1.96 * se, read: z >= 2 ? 'clear' : z >= 1 ? 'leaning' : 'none', n };
}
// ---------- times ----------
export const toMin = (t) => {
    if (typeof t !== 'string')
        return null;
    const m = t.match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
/** Minutes after noon, so evening times past midnight sort after 23:59. */
export const eveningMin = (t) => {
    const m = toMin(t);
    return m == null ? null : (m - 12 * 60 + 24 * 60) % (24 * 60);
};
export const fromEvening = (n) => (n == null ? '–' : clock(n + 12 * 60));
export const clock = (n) => {
    if (n == null)
        return '–';
    const t = ((Math.round(n) % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
// ---------- food ----------
export const isFullDay = (d) => !!d && d.kcal != null && d.kcal >= FULL_DAY_KCAL;
/** Per-day coffee and treat figures from the FatSecret entries. */
export function entryDays(entries, patterns) {
    const by = new Map();
    for (const e of entries) {
        const d = by.get(e.date) ?? { date: e.date, kcal: 0, carbs: 0, coffeeCarbs: 0, coffeeKcal: 0, treatKcal: 0 };
        d.kcal += e.kcal;
        d.carbs += e.carbs;
        if (COFFEE.test(e.food)) {
            d.coffeeCarbs += e.carbs;
            d.coffeeKcal += e.kcal;
        }
        else {
            const g = groupOf(e.food, patterns);
            if (!NOT_TREATS.test(g))
                d.treatKcal += e.kcal;
        }
        by.set(e.date, d);
    }
    return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export const isCoffee = (food) => COFFEE.test(food);
/** Average next-morning ketosis by that day's net carbs. */
export function ketoBands(food, byDate, from, limit = 50) {
    const bands = [
        { label: `${limit} g or less`, lo: -Infinity, hi: limit },
        { label: `${limit}–80 g`, lo: limit, hi: 80 },
        { label: '80–120 g', lo: 80, hi: 120 },
        { label: 'Over 120 g', lo: 120, hi: Infinity },
    ].filter((b) => b.hi > b.lo);
    return bands.map((b) => {
        const ds = food.filter((d) => d.date >= from && isFullDay(d) && d.netCarbs != null && d.netCarbs > b.lo && d.netCarbs <= b.hi);
        const next = (k) => nums(ds.map((d) => num(byDate.get(addDays(d.date, 1)), k)));
        const k = next('ketosis');
        return { label: b.label, ketosis: mean(k), ppm: mean(next('ketosisPpm')), days: ds.length, readings: k.length };
    });
}
/** Biggest carb sources: net carbs per fully logged day in the range. */
export function carbSources(entries, food, from, to, n = 8) {
    const full = new Set([...food.values()].filter((d) => d.date >= from && d.date <= to && isFullDay(d)).map((d) => d.date));
    const by = new Map();
    for (const e of entries) {
        if (!full.has(e.date))
            continue;
        const key = e.food.trim();
        by.set(key, (by.get(key) ?? 0) + Math.max(0, e.carbs - e.fibre));
    }
    const days = full.size || 1;
    return {
        days: full.size,
        rows: [...by.entries()].map(([food, g]) => ({ food, perDay: g / days, coffee: isCoffee(food) })).sort((a, b) => b.perDay - a.perDay).slice(0, n),
    };
}
export function scoreDays(days, kind) {
    const [k, lo, hi] = kind === 'histamine' ? ['histamine', 'histLow', 'histHigh'] : ['fodmap', 'fodmapLow', 'fodmapHigh'];
    const out = [];
    for (const d of days) {
        const v = num(d, k);
        if (v == null)
            continue;
        const src = String(d.f.scoreSource ?? '').toLowerCase();
        out.push({ date: d.date, value: v, low: num(d, lo), high: num(d, hi), fromNotes: !!src && !src.includes('fatsecret') });
    }
    return out;
}
export function rollingMean(xs, n = 7) {
    return xs.map((x) => {
        const win = xs.filter((y) => y.date <= x.date && y.date > addDays(x.date, -n));
        return { date: x.date, value: mean(win.map((y) => y.value)) };
    });
}
export function scoreSources(feed, kind, from, to, n = 12) {
    const rows = inRange(feed, from, to);
    const days = new Set(rows.map((r) => r.date)).size || 1;
    const by = new Map();
    for (const r of rows) {
        const v = kind === 'histamine' ? r.hist : r.fodmap;
        const g = by.get(r.group) ?? { pts: 0, days: new Set() };
        g.pts += v;
        if (v > 0)
            g.days.add(r.date);
        by.set(r.group, g);
    }
    const total = [...by.values()].reduce((a, g) => a + g.pts, 0) || 1;
    return [...by.entries()]
        .map(([group, g]) => ({ group, perDay: g.pts / days, share: g.pts / total, days: g.days.size }))
        .filter((r) => r.perDay > 0)
        .sort((a, b) => b.perDay - a.perDay)
        .slice(0, n);
}
/** Scored days split into thirds, with that night's sleep and that day's stress. */
export function scoreThirds(scores, oura) {
    if (scores.length < 9)
        return [];
    const sorted = [...scores].sort((a, b) => a.value - b.value);
    const size = Math.ceil(sorted.length / 3);
    return ['Lowest third', 'Middle third', 'Highest third'].map((label, i) => {
        const part = sorted.slice(i * size, (i + 1) * size);
        const night = part.map((s) => nightAfter(oura, s.date));
        return {
            label,
            range: [part[0]?.value, part[part.length - 1]?.value],
            days: part.length,
            sleep: mean(nums(night.map((o) => o?.sleepScore))),
            awake: mean(nums(night.map((o) => o?.awakeMin))),
            stress: mean(nums(part.map((s) => oura.get(s.date)?.stressMin))),
        };
    });
}
/** Antihistamine taken vs not, from the first day it was marked. */
export function antihistamine(days, oura, from, column = 'Antihistamine') {
    const firstMarked = days.find((d) => d.supps[column])?.date;
    if (!firstMarked)
        return null;
    const start = firstMarked > from ? firstMarked : from;
    const ds = days.filter((d) => d.date >= start && num(d, 'histamine') != null);
    const byDate = new Map(days.map((d) => [d.date, d]));
    const side = (taken) => {
        const xs = ds.filter((d) => !!d.supps[column] === taken);
        return {
            days: xs.length,
            hist: mean(nums(xs.map((d) => num(d, 'histamine')))),
            histBefore: mean(nums(xs.map((d) => num(byDate.get(addDays(d.date, -1)), 'histamine')))),
            fodmap: mean(nums(xs.map((d) => num(d, 'fodmap')))),
            sleep: mean(nums(xs.map((d) => nightAfter(oura, d.date)?.sleepScore))),
            stress: mean(nums(xs.map((d) => oura.get(d.date)?.stressMin))),
        };
    };
    return { since: start, taken: side(true), not: side(false) };
}
/** Container-food kcal per day; cream coffee kept apart and never counted. */
export function containerByDay(portions, patterns) {
    const by = new Map();
    for (const p of portions) {
        const g = groupOf(p.food, patterns);
        const d = by.get(p.date) ?? { kcal: 0, cream: 0, byGroup: {}, wentBack: false };
        if (g === CREAM_COFFEE)
            d.cream += p.kcal;
        else {
            d.kcal += p.kcal;
            d.byGroup[g] = (d.byGroup[g] ?? 0) + p.kcal;
            if (p.entries >= 2)
                d.wentBack = true;
        }
        by.set(p.date, d);
    }
    return by;
}
/** A food's usual day: median kcal over every day it was logged, once it has 5+ days. */
export function usualPortions(portions, patterns) {
    const by = new Map();
    for (const p of portions) {
        if (groupOf(p.food, patterns) === CREAM_COFFEE)
            continue;
        by.set(p.food, [...(by.get(p.food) ?? []), p.kcal]);
    }
    const out = new Map();
    for (const [f, xs] of by)
        if (xs.length >= 5)
            out.set(f, median(xs));
    return out;
}
export function portionWindow(food, container, portions, usual, from, to, bigKcal) {
    const full = food.filter((d) => d.date >= from && d.date <= to && isFullDay(d)).map((d) => d.date);
    const over = new Set(portions.filter((p) => p.date >= from && p.date <= to && usual.has(p.food) && p.kcal > 1.5 * usual.get(p.food)).map((p) => p.date));
    const c = full.map((d) => container.get(d));
    return {
        fullDays: full.length,
        kcal: mean(c.map((x) => x?.kcal ?? 0)),
        bigDays: c.filter((x) => (x?.kcal ?? 0) >= bigKcal).length,
        wentBack: c.filter((x) => x?.wentBack).length,
        overUsual: full.filter((d) => over.has(d)).length,
        cream: mean(c.map((x) => x?.cream ?? 0)),
    };
}
export function portionTrend(now, before, base) {
    const pct = (a, b) => (a != null && b ? (a - b) / b : null);
    const vsBefore = pct(now, before);
    const vsBase = pct(now, base);
    let label = 'Steady';
    if (vsBefore != null && vsBefore >= 0.25 && (vsBase == null || vsBase > 0))
        label = 'Rising';
    else if (vsBase != null && vsBase >= 0.25)
        label = 'Above usual';
    else if (vsBase != null && vsBase <= -0.25)
        label = 'Below usual';
    return { label, vsBefore, vsBase };
}
/** Container kcal per fully logged day each week, by group. Weeks with under 3 logged days are dropped. */
export function portionWeekly(food, container, from, bigKcal) {
    const weeks = new Map();
    for (const d of food)
        if (d.date >= from && isFullDay(d))
            weeks.set(weekStart(d.date), [...(weeks.get(weekStart(d.date)) ?? []), d.date]);
    return [...weeks.entries()]
        .filter(([, ds]) => ds.length >= 3)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([week, ds]) => {
        const byGroup = {};
        for (const d of ds)
            for (const [g, k] of Object.entries(container.get(d)?.byGroup ?? {}))
                byGroup[g] = (byGroup[g] ?? 0) + k / ds.length;
        return { week, days: ds.length, byGroup, total: Object.values(byGroup).reduce((a, b) => a + b, 0), bigDays: ds.filter((d) => (container.get(d)?.kcal ?? 0) >= bigKcal).length };
    });
}
export function foodsToWatch(portions, patterns, usual, from, n = 15) {
    const by = new Map();
    for (const p of portions) {
        if (p.date < from)
            continue;
        const g = groupOf(p.food, patterns);
        if (g === CREAM_COFFEE)
            continue;
        by.set(p.food, [...(by.get(p.food) ?? []), p]);
    }
    return [...by.entries()]
        .filter(([, ps]) => ps.length >= 3)
        .map(([food, ps]) => {
        const u = usual.get(food) ?? null;
        const k = ps.map((p) => p.kcal);
        return {
            food,
            group: groupOf(food, patterns),
            days: ps.length,
            total: k.reduce((a, b) => a + b, 0),
            usual: u,
            avg: mean(k),
            largest: Math.max(...k),
            overDays: u ? ps.filter((p) => p.kcal > 1.5 * u).length : 0,
            backDays: ps.filter((p) => p.entries >= 2).length,
        };
    })
        .sort((a, b) => b.total - a.total)
        .slice(0, n);
}
/** What follows a big day vs any other fully logged day. */
export function bigDayCost(food, container, byDate, from, bigKcal) {
    const full = food.filter((d) => d.date >= from && isFullDay(d));
    const big = (d) => (container.get(d)?.kcal ?? 0) >= bigKcal;
    const split = (get) => {
        const a = [];
        const b = [];
        for (const d of full) {
            const v = get(d.date);
            if (v != null)
                (big(d.date) ? a : b).push(v);
        }
        return difference(a, b);
    };
    const w = (d, k) => {
        const a = num(byDate.get(d), 'weight');
        const z = num(byDate.get(addDays(d, k)), 'weight');
        return a != null && z != null ? z - a : null;
    };
    return {
        nextMorning: split((d) => w(d, 1)),
        threeMornings: split((d) => w(d, 3)),
        ketosis: split((d) => num(byDate.get(addDays(d, 1)), 'ketosis')),
    };
}
/** Does one big day lead to another? Back-to-back logged days only. */
export function bigDayChain(food, container, from, bigKcal) {
    const pairs = [...food.values()].filter((d) => d.date >= from && isFullDay(d) && isFullDay(food.get(addDays(d.date, 1))));
    const big = (d) => (container.get(d)?.kcal ?? 0) >= bigKcal;
    const side = (after) => {
        const xs = pairs.filter((d) => big(d.date) === after).map((d) => addDays(d.date, 1));
        return {
            days: xs.length,
            bigShare: xs.length ? xs.filter(big).length / xs.length : null,
            container: mean(xs.map((d) => container.get(d)?.kcal ?? 0)),
            kcal: mean(nums(xs.map((d) => food.get(d)?.kcal))),
        };
    };
    return { afterBig: side(true), afterOther: side(false) };
}
/** Share of fully logged days that were big, by what came before. Groups under 10 days aren't shown. */
export function bigDayTriggers(food, container, oura, from, bigKcal) {
    const full = food.filter((d) => d.date >= from && isFullDay(d)).map((d) => d.date);
    const big = (d) => (container.get(d)?.kcal ?? 0) >= bigKcal;
    const share = (label, ds) => ({ label, days: ds.length, share: ds.length >= 10 ? ds.filter(big).length / ds.length : null });
    const dow = (d) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = Sunday
    const weekend = full.filter((d) => [0, 6].includes(dow(d)));
    const sleepBefore = (d) => oura.get(d)?.sleepScore ?? null; // the night ending that morning
    const stressBefore = (d) => oura.get(addDays(d, -1))?.stressMin ?? null;
    return [
        share('Weekend', weekend),
        share('Weekday', full.filter((d) => !weekend.includes(d))),
        share('Sleep under 75 the night before', full.filter((d) => (sleepBefore(d) ?? 100) < 75)),
        share('Sleep 75+ the night before', full.filter((d) => sleepBefore(d) != null && sleepBefore(d) >= 75)),
        share('Over 90 stress minutes the day before', full.filter((d) => (stressBefore(d) ?? 0) > 90)),
        share('90 or fewer the day before', full.filter((d) => stressBefore(d) != null && stressBefore(d) <= 90)),
    ];
}
// ---------- fasting ----------
/** Fast length in hours; the sheet may hold a duration (fraction of a day) or hours. */
export const fastHours = (d) => {
    // Set from the Fasts tab (long fasts split across days) or from Tracking.
    if (d && 'fast.hours' in d.f) {
        const merged = d.f['fast.hours'];
        return typeof merged === 'number' && merged > 0 ? merged : null;
    }
    const v = d?.f.fastHours;
    if (typeof v !== 'number' || v <= 0)
        return null;
    return v < 2 ? v * 24 : v;
};
export function fastHeadline(days, today, goal) {
    const win = (end) => days.filter((d) => d.date > addDays(end, -7) && d.date <= end);
    const now = win(today);
    const prev = win(addDays(today, -7));
    const h = nums(now.map(fastHours));
    const last = [...days].reverse().find((d) => fastHours(d) != null);
    return {
        avg: mean(h),
        prev: mean(nums(prev.map(fastHours))),
        count: h.length,
        hit: h.filter((x) => x >= goal).length,
        lastDate: last?.date ?? null,
        lastMeal: median(nums(now.map((d) => eveningMin(d.f.fastStart)))),
        lastMealPrev: median(nums(prev.map((d) => eveningMin(d.f.fastStart)))),
        breakFast: median(nums(now.map((d) => toMin(d.f.fastEnd)))),
        breakFastPrev: median(nums(prev.map((d) => toMin(d.f.fastEnd)))),
    };
}
export function fastWeekly(days, goal) {
    const by = new Map();
    for (const d of days)
        by.set(weekStart(d.date), [...(by.get(weekStart(d.date)) ?? []), d]);
    return [...by.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([week, ds]) => {
        const h = nums(ds.map(fastHours));
        const kg = nums(ds.map((d) => num(d, 'weight'))).filter((v) => v >= 40 && v <= 200);
        return { week, avg: mean(h), fasts: h.length, hit: h.filter((x) => x >= goal).length, weighIns: kg.length, kg: mean(kg) };
    });
}
/** Next week's weight change by this week's average fast. */
export function fastEffect(weeks) {
    const bands = [
        { label: 'Under 16 h', lo: 0, hi: 16 },
        { label: '16–17.5 h', lo: 16, hi: 17.5 },
        { label: '17.5 h or more', lo: 17.5, hi: Infinity },
    ];
    const byWeek = new Map(weeks.map((w) => [w.week, w]));
    const pairs = weeks
        .map((w) => ({ w, next: byWeek.get(addDays(w.week, 7)) }))
        .filter(({ w, next }) => w.fasts >= 4 && w.weighIns >= 4 && next && next.weighIns >= 4 && w.avg != null && w.kg != null && next.kg != null);
    return bands.map((b) => {
        const xs = pairs.filter(({ w }) => w.avg >= b.lo && w.avg < b.hi).map(({ w, next }) => next.kg - w.kg);
        return { label: b.label, change: mean(xs), weeks: xs.length };
    });
}
/** Last meal time and the night that followed (the fast ends on the row's date, so that night ends that morning). */
export function lastMealNights(days, oura, from) {
    const bands = [
        { label: 'Before 19:00', lo: -Infinity, hi: 7 * 60 },
        { label: '19:00–20:30', lo: 7 * 60, hi: 8.5 * 60 },
        { label: 'After 20:30', lo: 8.5 * 60, hi: Infinity },
    ];
    return bands.map((b) => {
        const ds = days.filter((d) => d.date >= from).filter((d) => {
            const m = eveningMin(d.f.fastStart);
            return m != null && m >= b.lo && m < b.hi;
        });
        const o = ds.map((d) => oura.get(d.date));
        return { label: b.label, nights: nums(o.map((x) => x?.sleepScore)).length, sleep: mean(nums(o.map((x) => x?.sleepScore))), awake: mean(nums(o.map((x) => x?.awakeMin))), lowestHr: mean(nums(o.map((x) => x?.lowestHr))) };
    });
}
export function drinksByDay(drinks) {
    const by = new Map();
    const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
    for (const d of drinks) {
        const x = by.get(d.date) ?? { date: d.date, total: 0, water: 0, coffee: 0, tea: 0, other: 0, count: 0, after20: 0, first: null, last: null, lastCoffee: null, lastTea: null, caffeine: 0, alcohol: 0 };
        x.total += d.ml;
        x.count++;
        x.caffeine += d.caffeine ?? 0;
        x.alcohol = Math.round((x.alcohol + (d.alcohol ?? 0)) * 10) / 10;
        if (d.kind === 'Water')
            x.water += d.ml;
        else if (d.kind === 'Coffee')
            x.coffee += d.ml;
        else if (d.kind === 'Tea')
            x.tea += d.ml;
        else
            x.other += d.ml;
        if (d.time) {
            if (d.time >= '20:00')
                x.after20 += d.ml;
            x.first = !x.first || d.time < x.first ? d.time : x.first;
            x.last = later(x.last, d.time);
            if (d.kind === 'Coffee')
                x.lastCoffee = later(x.lastCoffee, d.time);
            if (d.kind === 'Tea')
                x.lastTea = later(x.lastTea, d.time);
        }
        by.set(d.date, x);
    }
    return by;
}
export function drinksHeadline(days, today) {
    const all = [...days.values()];
    const end = all.length ? (all[all.length - 1].date < today ? all[all.length - 1].date : today) : today;
    const win = (e) => inRange(all, addDays(e, -6), e);
    const now = win(end);
    const prev = win(addDays(end, -7));
    const avg = (xs, k) => mean(xs.map((x) => x[k]));
    const t = (xs, k) => mean(nums(xs.map((x) => toMin(x[k]))));
    return {
        through: end,
        days: now.length,
        total: avg(now, 'total'),
        totalPrev: avg(prev, 'total'),
        water: avg(now, 'water'),
        waterPrev: avg(prev, 'water'),
        coffee: avg(now, 'coffee'),
        lastCoffee: t(now, 'lastCoffee'),
        lastCoffeePrev: t(prev, 'lastCoffee'),
        after20: avg(now, 'after20'),
        lastDrink: t(now, 'last'),
        lastDrinkPrev: t(prev, 'last'),
    };
}
export function drinksWeekly(days, from) {
    const by = new Map();
    for (const d of days.values())
        if (d.date >= from)
            by.set(weekStart(d.date), [...(by.get(weekStart(d.date)) ?? []), d]);
    return [...by.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([week, ds]) => ({
        week,
        days: ds.length,
        water: mean(ds.map((d) => d.water)),
        coffee: mean(ds.map((d) => d.coffee)),
        tea: mean(ds.map((d) => d.tea)),
        other: mean(ds.map((d) => d.other)),
        after20: mean(ds.map((d) => d.after20)),
        lastDrink: mean(nums(ds.map((d) => toMin(d.last)))),
    }));
}
/** Last coffee time and that night's sleep. */
export function coffeeNights(days, oura, from) {
    const bands = [
        { label: 'Before 12:00', lo: 0, hi: 12 * 60 },
        { label: '12:00–15:00', lo: 12 * 60, hi: 15 * 60 },
        { label: 'After 15:00', lo: 15 * 60, hi: 24 * 60 },
    ];
    return bands.map((b) => {
        const ds = [...days.values()].filter((d) => d.date >= from).filter((d) => {
            const m = toMin(d.lastCoffee);
            return m != null && m >= b.lo && m < b.hi;
        });
        const o = ds.map((d) => nightAfter(oura, d.date));
        return { label: b.label, nights: nums(o.map((x) => x?.sleepScore)).length, sleep: mean(nums(o.map((x) => x?.sleepScore))), latency: mean(nums(o.map((x) => x?.latencyMin))), awake: mean(nums(o.map((x) => x?.awakeMin))) };
    });
}
// ---------- supplements ----------
const PLAN_PER_DAY = { daily: 1, 'every 3': 1 / 3, monthly: 2 / 30.4 };
/** Planned doses a day; a "5 days ON / 2 days OFF" cycle takes two days a week off. */
export const planPerDay = (frequency, cycle = '') => {
    const n = PLAN_PER_DAY[frequency.trim().toLowerCase()] ?? null;
    const on = cycle.match(/(\d+)\s*days?\s*on\s*\/\s*(\d+)\s*days?\s*off/i);
    return n != null && on ? n * (Number(on[1]) / (Number(on[1]) + Number(on[2]))) : n;
};
/** Each supplement column against the plan. Windows end on the latest day with anything marked. */
export function supplements(days, columns, plan, weeksBack = 10) {
    const lastMarked = [...days].reverse().find((d) => Object.values(d.supps).some(Boolean))?.date ?? null;
    if (!lastMarked)
        return { end: null, rows: [], weekStarts: [] };
    const inWin = (n) => days.filter((d) => d.date > addDays(lastMarked, -n) && d.date <= lastMarked);
    const d30 = inWin(30);
    const d90 = inWin(90);
    const thisWeek = weekStart(lastMarked);
    const weekStarts = Array.from({ length: weeksBack }, (_, i) => addDays(thisWeek, -7 * (weeksBack - 1 - i)));
    const key = (s) => s.trim().toLowerCase();
    const planBy = new Map(plan.map((p) => [key(p.name), p]));
    const rows = columns.map((name) => {
        const p = planBy.get(key(name)) ?? null;
        const perDay = p ? planPerDay(p.frequency, p.cycle) : null;
        const taken90 = d90.filter((d) => d.supps[name]).length;
        const planned90 = perDay != null ? Math.round(perDay * 90) : null;
        const last = [...days].reverse().find((d) => d.supps[name])?.date ?? null;
        const weeks = weekStarts.map((w) => days.filter((d) => d.date >= w && d.date < addDays(w, 7) && d.supps[name]).length);
        return { name, plan: p, perDay, taken30: d30.filter((d) => d.supps[name]).length, taken90, planned90, pct90: planned90 ? Math.min(1, taken90 / planned90) : null, last, weeks };
    });
    return { end: lastMarked, rows, weekStarts };
}
export function suppHeadline(rows, days, end) {
    const pct = (freq) => {
        const rs = rows.filter((r) => r.plan && r.plan.frequency.trim().toLowerCase() === freq);
        const planned = rs.reduce((a, r) => a + (r.perDay ?? 0) * 30, 0);
        const taken = rs.reduce((a, r) => a + Math.min(r.taken30, (r.perDay ?? 0) * 30), 0);
        return planned ? taken / planned : null;
    };
    const any30 = end ? days.filter((d) => d.date > addDays(end, -30) && d.date <= end && Object.values(d.supps).some(Boolean)).length : 0;
    return { daily: pct('daily'), every3: pct('every 3'), any30, notOnPlan: rows.filter((r) => !r.plan && r.taken90 > 0).map((r) => r.name) };
}
/** Bedtime items: that night's sleep after taking vs other nights with something marked. */
export function bedtimeSleep(rows, days, oura, from) {
    const logged = days.filter((d) => d.date >= from && Object.values(d.supps).some(Boolean));
    return rows
        .filter((r) => /bed/i.test(r.plan?.timing ?? ''))
        .map((r) => {
        const night = (taken) => logged.filter((d) => !!d.supps[r.name] === taken).map((d) => nightAfter(oura, d.date)).filter((o) => !!o);
        const t = night(true);
        const o = night(false);
        const ok = t.length >= 3 && o.length >= 3;
        const m = (xs, k) => mean(nums(xs.map((x) => x[k])));
        return {
            name: r.name,
            nights: [t.length, o.length],
            sleep: ok ? (m(t, 'sleepScore') ?? 0) - (m(o, 'sleepScore') ?? 0) : null,
            awake: ok ? (m(t, 'awakeMin') ?? 0) - (m(o, 'awakeMin') ?? 0) : null,
        };
    });
}
export const daysSince = (d, today) => (d ? daysBetween(d, today) : null);
