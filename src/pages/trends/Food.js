import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { compare } from '../../calc/oura';
import { FULL_DAY_KCAL, carbSources, entryDays, isFullDay, ketoBands } from '../../calc/food';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { fmt, shortDate } from '../../ui/format';
import { Card, CompareTable, dayX, xDate } from './common';
import { BarList, NoTab, recentPeriod, useEntries } from './foodCommon';
const ROWS = [
    { label: 'Calories', get: (d) => d.kcal, dp: 0, higherIsBetter: false },
    { label: 'Net carbs (g)', get: (d) => d.netCarbs, dp: 0, higherIsBetter: false },
    { label: 'Fibre (g)', get: (d) => d.fibre, dp: 0, higherIsBetter: true },
    { label: 'Protein (g)', get: (d) => d.protein, dp: 0, higherIsBetter: true },
    { label: 'Sugar (g)', get: (d) => d.sugar, dp: 0, higherIsBetter: false },
];
const NUTRIENTS = [
    { label: 'Saturated fat (g)', get: (d) => d.satFat, aim: '–' },
    { label: 'Sodium (mg)', get: (d) => d.sodium, aim: 'under 2,000' },
    { label: 'Potassium (mg)', get: (d) => d.potassium, aim: '3,800 (NZ AI)' },
    { label: 'Fibre (g)', get: (d) => d.fibre, aim: '30 (NZ AI)' },
    { label: 'Protein (g)', get: (d) => d.protein, aim: '1.2–1.6 g per kg' },
];
export function FoodTopic() {
    const { model } = useApp();
    const today = todayIso();
    const period = recentPeriod(model?.settings.ketoRestart, today);
    const s = model?.settings;
    const baseFrom = s?.baselineStart && s.baselineEnd ? s.baselineStart : undefined;
    const earliest = [period.from, addDays(today, -27), baseFrom].filter(Boolean).sort()[0];
    const { entries, loading } = useEntries(earliest);
    if (!model || !s)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const food = model.food;
    if (!food.days.length)
        return _jsx(NoTab, { name: s.tabs.foodDaily, what: "FatSecret food" });
    const full = food.days.filter(isFullDay);
    const last = full[full.length - 1]?.date ?? today;
    const end = last < today ? last : today;
    const baseline = { start: s.baselineStart, end: s.baselineEnd };
    const hasBase = !!(s.baselineStart && s.baselineEnd);
    const eds = entries ? entryDays(entries, food.patterns).filter((e) => isFullDay(food.byDate.get(e.date))) : [];
    const share = (k, of) => (e) => (e[of] > 0 ? (e[k] / e[of]) * 100 : null);
    const rows = [
        ...ROWS.map((r) => ({ label: r.label, c: compare(full, r.get, end, baseline), dp: r.dp, unit: r.unit, higherIsBetter: r.higherIsBetter })),
        ...(entries
            ? [
                { label: 'Coffee share of carbs', c: compare(eds, share('coffeeCarbs', 'carbs'), end, baseline), dp: 0, unit: '%', higherIsBetter: false },
                { label: 'Treats and takeaways, share of kcal', c: compare(eds, share('treatKcal', 'kcal'), end, baseline), dp: 0, unit: '%', higherIsBetter: false },
            ]
            : []),
    ];
    // Net carbs each day for 28 days, coloured by the next morning's ketosis.
    const from28 = addDays(end, -27);
    const k = (d) => {
        const v = model.byDate.get(addDays(d.date, 1))?.f.ketosis;
        return typeof v === 'number' ? v : null;
    };
    const days28 = food.days.filter((d) => d.date >= from28 && d.date <= end && d.netCarbs != null);
    const band = (lo, hi) => days28.filter((d) => { const v = k(d); return v != null && v >= lo && v < hi; });
    const pts = (ds) => ds.map((d) => ({ x: dayX(d.date), y: d.netCarbs, faded: !isFullDay(d) }));
    const keto = ketoBands(food.days, model.byDate, period.from, s.netCarbsLimit);
    const sources = entries ? carbSources(entries, food.byDate, period.from, today) : null;
    const nb = (get, from, to) => {
        const xs = full.filter((d) => d.date >= from && d.date <= to).map(get).filter((v) => v != null);
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    return (_jsxs(_Fragment, { children: [_jsx(Card, { title: "Last 7 days vs before", note: `Fully logged days only (${FULL_DAY_KCAL}+ kcal), up to ${shortDate(end)}. ${hasBase ? `Base: ${shortDate(s.baselineStart)} – ${shortDate(s.baselineEnd)}.` : 'Set a comparison baseline in Settings to add a third column.'}${loading ? ' Loading food entries…' : ''}`, children: _jsx(CompareTable, { title: "Per day", rows: rows, hasBaseline: hasBase }) }), _jsxs(Card, { title: "Net carbs each day", note: `Last 28 days. Colour is the next morning's Ketosis Level; faded bars are part-logged days. Dashed line at ${s.netCarbsLimit} g.`, children: [_jsx(SeriesChart, { label: "Net carbs each day, coloured by next-morning ketosis", series: [
                            { name: 'Ketosis 4+', tone: 's5', kind: 'bars', points: pts(band(4, 99)) },
                            { name: 'Ketosis 3', tone: 's1', kind: 'bars', points: pts(band(3, 4)) },
                            { name: 'Ketosis 1–2', tone: 's3', kind: 'bars', points: pts(band(-1, 3)) },
                            { name: 'No reading', tone: 'muted', kind: 'bars', points: pts(days28.filter((d) => k(d) == null)) },
                        ], yLines: [{ y: s.netCarbsLimit }], xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0), unit: "g", zero: true, height: 190 }), _jsx(Legend, { items: [{ name: 'Ketosis 4+', tone: 's5', kind: 'bar' }, { name: '3', tone: 's1', kind: 'bar' }, { name: '1–2', tone: 's3', kind: 'bar' }, { name: 'No reading', tone: 'muted', kind: 'bar' }] })] }), _jsxs("div", { class: "two-col", children: [_jsx(Card, { title: "Net carbs and next-morning ketosis", note: `Fully logged days ${period.label}.`, children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Net carbs that day" }), _jsx("th", { class: "num", children: "Ketosis" }), _jsx("th", { class: "num", children: "ppm" }), _jsx("th", { class: "num", children: "Days" })] }) }), _jsx("tbody", { children: keto.map((b) => _jsxs("tr", { children: [_jsx("td", { children: b.label }), _jsx("td", { class: "num", children: _jsx("b", { children: fmt(b.ketosis, 1) }) }), _jsx("td", { class: "num", children: fmt(b.ppm, 0) }), _jsx("td", { class: "num", children: b.days })] }, b.label)) })] }) }) }), _jsx(Card, { title: "Where the carbs come from", note: sources ? `Net carbs per fully logged day ${period.label} (${sources.days} days). Coffee drinks in orange.` : loading ? 'Loading food entries…' : 'Food entries load when you are online and signed in.', children: sources && _jsx(BarList, { rows: sources.rows.map((r) => ({ name: r.food, value: r.perDay, alt: r.coffee })), unit: " g", dp: 1 }) })] }), _jsx(Card, { title: "Nutrients the sheet doesn't track", note: "Per fully logged day. Sodium is food only. Potassium is a floor, because many FatSecret foods have no value.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Per day" }), _jsx("th", { class: "num", children: "Last 28 days" }), hasBase && _jsx("th", { class: "num", children: "Base" }), _jsx("th", { class: "num", children: "Aim" })] }) }), _jsx("tbody", { children: NUTRIENTS.map((n) => (_jsxs("tr", { children: [_jsx("td", { children: n.label }), _jsx("td", { class: "num", children: _jsx("b", { children: fmt(nb(n.get, from28, end), 0) }) }), hasBase && _jsx("td", { class: "num", children: fmt(nb(n.get, s.baselineStart, s.baselineEnd), 0) }), _jsx("td", { class: "num muted", children: n.aim })] }, n.label))) })] }) }) })] }));
}
