import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { READ_LABEL, bigDayChain, bigDayCost, bigDayTriggers, containerByDay, foodsToWatch, isFullDay, portionTrend, portionWeekly, portionWindow, usualPortions } from '../../calc/food';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { NoTab, pct } from './foodCommon';
const TONES = ['s1', 's2', 's3', 's4', 's5'];
const SINCE = [
    { id: '90 d', days: 90 },
    { id: '1 yr', days: 365 },
    { id: 'All', days: 0 },
];
export function PortionsTopic() {
    const { model } = useApp();
    const [since, setSince] = useState('All');
    const [watch, setWatch] = useState('90 d');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const food = model.food;
    if (!food.portions.length)
        return _jsx(NoTab, { name: s.tabs.portions, what: "portion control" });
    if (!food.days.length)
        return _jsx(NoTab, { name: s.tabs.foodDaily, what: "portion control" });
    const today = todayIso();
    const container = containerByDay(food.portions, food.patterns);
    const usual = usualPortions(food.portions, food.patterns);
    const lastFull = [...food.days].reverse().find(isFullDay)?.date ?? today;
    const end = lastFull < today ? lastFull : today;
    const win = (e, n = 28) => portionWindow(food.days, container, food.portions, usual, addDays(e, -(n - 1)), e, s.bigDayKcal);
    const now = win(end);
    const before = win(addDays(end, -28));
    const hasBase = !!(s.baselineStart && s.baselineEnd);
    const base = hasBase ? portionWindow(food.days, container, food.portions, usual, s.baselineStart, s.baselineEnd, s.bigDayKcal) : null;
    const trend = portionTrend(now.kcal, before.kcal, base?.kcal ?? null);
    const perWeek = (w) => (w && w.fullDays ? (w.bigDays / w.fullDays) * 7 : null);
    const weeks = portionWeekly(food.days, container, addDays(end, -26 * 7), s.bigDayKcal);
    const totals = new Map();
    for (const w of weeks)
        for (const [g, k] of Object.entries(w.byGroup))
            totals.set(g, (totals.get(g) ?? 0) + k);
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    const shown = top.slice(0, 4);
    const series = [...shown, 'Everything else'].map((g, i) => ({
        name: g,
        tone: i < 4 ? TONES[i] : 'muted',
        kind: 'bars',
        points: weeks.map((w) => ({ x: dayX(w.week), y: i < 4 ? w.byGroup[g] ?? 0 : Object.entries(w.byGroup).filter(([k]) => !shown.includes(k)).reduce((a, [, v]) => a + v, 0) })),
    }));
    const watchFrom = (() => { const d = SINCE.find((x) => x.id === watch).days; return d ? addDays(today, -d) : '0000-00-00'; })();
    const foods = foodsToWatch(food.portions, food.patterns, usual, watchFrom);
    const costFrom = (() => { const d = SINCE.find((x) => x.id === since).days; return d ? addDays(today, -d) : '0000-00-00'; })();
    const cost = bigDayCost(food.days, container, model.byDate, costFrom, s.bigDayKcal);
    const chain = bigDayChain(food.byDate, container, costFrom, s.bigDayKcal);
    const triggers = bigDayTriggers(food.days, container, model.oura.byDate, costFrom, s.bigDayKcal);
    const switcher = (val, set, label) => (_jsx("div", { class: "seg", role: "group", "aria-label": label, children: SINCE.map((p) => _jsx("button", { "aria-pressed": val === p.id ? 'true' : 'false', onClick: () => set(p.id), children: p.id }, p.id)) }));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Container foods, last 28 days", value: `${fmt(now.kcal, 0)} kcal`, sub: `a day · 28 before ${fmt(before.kcal, 0)}${base ? ` · base ${fmt(base.kcal, 0)}` : ''}` }), _jsx(Tile, { label: "Trend", value: trend.label, sub: `${signed(trend.vsBefore != null ? trend.vsBefore * 100 : null, 0, '%')} vs 28 days before${trend.vsBase != null ? ` · ${signed(trend.vsBase * 100, 0, '%')} vs base` : ''}`, subClass: trend.label === 'Rising' || trend.label === 'Above usual' ? 'bad' : trend.label === 'Below usual' ? 'good' : '' }), _jsx(Tile, { label: "Big days, last 28", value: `${now.bigDays}`, sub: `${fmt(perWeek(now), 1)} a week${base ? ` · base ${fmt(perWeek(base), 1)}` : ''}` }), _jsx(Tile, { label: "Went back / over usual", value: `${now.wentBack} / ${now.overUsual}`, sub: `days, of ${now.fullDays} fully logged` }), _jsx(Tile, { label: "Cream coffee, last 28", value: `${fmt(now.cream, 0)} kcal`, sub: `a day${base ? ` · base ${fmt(base.cream, 0)}` : ''}` }), _jsx(Tile, { label: "Days not fully logged", value: `${28 - now.fullDays}`, sub: `of 28, through ${shortDate(end)}` })] }), _jsxs(Card, { title: "Container foods each week", note: `kcal per fully logged day, last 26 weeks. Weeks with under 3 logged days are left out. A big day is ${s.bigDayKcal}+ kcal from these foods; cream coffee is never counted. Patterns and groups come from the ${s.tabs.portions} tab.`, children: [_jsx(SeriesChart, { label: "Container-food kcal per day each week, by group", series: series, stack: true, xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0), unit: "kcal", height: 210, yLines: base?.kcal ? [{ y: Math.round(base.kcal), label: 'base' }] : [] }), _jsx(Legend, { items: series.map((x) => ({ name: x.name, tone: x.tone, kind: 'bar' })) })] }), _jsx(Card, { title: "Foods to watch", right: switcher(watch, setWatch, 'Foods to watch period'), note: "Foods on 3+ days, by total kcal. Usual is the food's middle day over all its days (once it has 5). Over usual is a day above 1.5\u00D7 that.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Food" }), _jsx("th", { class: "opt", children: "Group" }), _jsx("th", { class: "num", children: "Days" }), _jsx("th", { class: "num", children: "Usual" }), _jsx("th", { class: "num opt", children: "Average" }), _jsx("th", { class: "num", children: "Largest" }), _jsx("th", { class: "num", children: "Over" }), _jsx("th", { class: "num opt", children: "Back" })] }) }), _jsx("tbody", { children: foods.map((f) => (_jsxs("tr", { children: [_jsx("td", { children: f.food }), _jsx("td", { class: "opt muted", children: f.group }), _jsx("td", { class: "num", children: f.days }), _jsx("td", { class: "num", children: fmt(f.usual, 0) }), _jsx("td", { class: "num opt", children: fmt(f.avg, 0) }), _jsx("td", { class: "num", children: fmt(f.largest, 0) }), _jsx("td", { class: "num", children: f.overDays }), _jsx("td", { class: "num opt", children: f.backDays })] }, f.food))) })] }) }) }), _jsx(Card, { title: "What a big day costs", right: switcher(since, setSince, 'Period'), note: "Big days against other fully logged days. Clear means the gap is more than twice its uncertainty; needs 5+ days each side.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "After a big day" }), _jsx("th", { class: "num", children: "Big" }), _jsx("th", { class: "num", children: "Other" }), _jsx("th", { class: "num", children: "Gap" }), _jsx("th", { class: "num", children: "Read" })] }) }), _jsx("tbody", { children: [
                                    ['Weight to next morning (kg)', cost.nextMorning, 2],
                                    ['Weight to 3 mornings later (kg)', cost.threeMornings, 2],
                                    ['Ketosis next morning', cost.ketosis, 1],
                                ].map(([l, d, dp]) => (_jsxs("tr", { children: [_jsxs("td", { children: [l, " ", _jsxs("span", { class: "muted small", children: ["(", d.n[0], " vs ", d.n[1], ")"] })] }), _jsx("td", { class: "num", children: signed(d.a, dp) }), _jsx("td", { class: "num", children: signed(d.b, dp) }), _jsx("td", { class: "num", children: _jsx("b", { children: signed(d.diff, dp) }) }), _jsx("td", { class: "num", children: READ_LABEL[d.read] })] }, l))) })] }) }) }), _jsxs("div", { class: "two-col", children: [_jsx(Card, { title: "Does one big day lead to another?", note: "Back-to-back fully logged days only.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "The next day" }), _jsx("th", { class: "num", children: "After a big day" }), _jsx("th", { class: "num", children: "After others" })] }) }), _jsxs("tbody", { children: [_jsxs("tr", { children: [_jsx("td", { children: "Share that were big" }), _jsx("td", { class: "num", children: _jsx("b", { children: pct(chain.afterBig.bigShare) }) }), _jsx("td", { class: "num", children: pct(chain.afterOther.bigShare) })] }), _jsxs("tr", { children: [_jsx("td", { children: "Container kcal" }), _jsx("td", { class: "num", children: fmt(chain.afterBig.container, 0) }), _jsx("td", { class: "num", children: fmt(chain.afterOther.container, 0) })] }), _jsxs("tr", { children: [_jsx("td", { children: "Total kcal" }), _jsx("td", { class: "num", children: fmt(chain.afterBig.kcal, 0) }), _jsx("td", { class: "num", children: fmt(chain.afterOther.kcal, 0) })] }), _jsxs("tr", { children: [_jsx("td", { children: "Days" }), _jsx("td", { class: "num", children: chain.afterBig.days }), _jsx("td", { class: "num", children: chain.afterOther.days })] })] })] }) }) }), _jsx(Card, { title: "What comes before a big day", note: "Share of fully logged days that were big. Groups under 10 days are too small to read.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Before" }), _jsx("th", { class: "num", children: "Big" }), _jsx("th", { class: "num", children: "Days" })] }) }), _jsx("tbody", { children: triggers.map((t) => _jsxs("tr", { children: [_jsx("td", { children: t.label }), _jsx("td", { class: "num", children: _jsx("b", { children: pct(t.share) }) }), _jsx("td", { class: "num", children: t.days })] }, t.label)) })] }) }) })] })] }));
}
