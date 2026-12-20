import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { daysBetween, todayIso } from '../../data/dates';
import { HISTORY_COLUMNS } from '../../data/oura';
import { atDay, byDay, byWeek, firstMonths, firstWeeks, fromHistory, fromTracking, habits, lastDays, nightSummary, withDrinks, nightWeeks } from '../../calc/journeys';
import { sleepHours } from '../../calc/oura';
import { drinksByDay } from '../../calc/food';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { fmt, monthYear, shortDate, signed, tone } from '../../ui/format';
import { Card } from './common';
const TONES = ['s1', 's2', 's3', 's4'];
const HABIT_ROWS = [
    { label: 'Carbs a day', get: (h) => h.carbs, dp: 0, unit: 'g' },
    { label: 'Ketosis level', get: (h) => h.ketosis, dp: 1 },
    { label: 'Median fast', get: (h) => h.medianFast, dp: 1, unit: 'h' },
    { label: 'Calories logged', get: (h) => h.calories, dp: 0 },
    { label: 'Weekly change', get: (h) => h.weeklyChange, dp: 2, unit: 'kg', signed: true },
    { label: 'Drinks a day', get: (h) => (h.drinksMl == null ? null : h.drinksMl / 1000), dp: 1, unit: 'L' },
    { label: 'Caffeine a day', get: (h) => h.caffeine, dp: 0, unit: 'mg' },
    { label: 'Alcohol days a week', get: (h) => h.alcoholDays, dp: 1 },
];
export function JourneysTopic() {
    const [what, setWhat] = useState('weight');
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "seg wide", role: "group", "aria-label": "Compare", children: [_jsx("button", { "aria-pressed": what === 'weight' ? 'true' : 'false', onClick: () => setWhat('weight'), children: "Weight" }), _jsx("button", { "aria-pressed": what === 'sleep' ? 'true' : 'false', onClick: () => setWhat('sleep'), children: "Sleep and heart" })] }), what === 'weight' ? _jsx(WeightJourneys, {}) : _jsx(SleepJourneys, {})] }));
}
const SLEEP_ROWS = [
    { label: 'In bed', get: (s) => fmt(s.inBed, 1, 'h') },
    { label: 'Asleep', get: (s) => fmt(s.asleep, 1, 'h') },
    { label: 'Lowest HR (Oura)', get: (s) => fmt(s.lowestHr, 0) },
    { label: 'Waking HR (phone)', get: (s) => fmt(s.morningHr, 0) },
    { label: 'Morning BP', get: (s) => (s.bpSys != null && s.bpDia != null ? `${fmt(s.bpSys, 0)}/${fmt(s.bpDia, 0)}` : '–') },
];
function SleepJourneys() {
    const { model } = useApp();
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const start = s.ketoRestart ?? s.journeyStart;
    if (!start)
        return _jsx("div", { class: "card muted", children: "Set your latest restart date in Settings to compare journeys." });
    const night = (d) => {
        const o = model.oura.byDate.get(d);
        return o ? { inBed: o.nightOk && o.inBedMin != null && o.inBedMin >= 180 ? o.inBedMin / 60 : null, asleep: sleepHours(o), lowestHr: o.lowestHr } : undefined;
    };
    const all = [fromTracking(model.days, start, 'Now'), ...fromHistory(model.history, night)];
    const tones = new Map(all.map((j, i) => [j.name, TONES[i % TONES.length]]));
    const sums = all.map((j) => ({ j, s: nightSummary(firstWeeks(j)) }));
    const weeksIn = Math.min(12, Math.max(1, Math.floor(daysBetween(start, todayIso()) / 7) + 1));
    const asleepNow = nightSummary(firstWeeks(all[0], weeksIn)).asleep;
    const others = all.slice(1).map((j) => ({ j, v: nightSummary(firstWeeks(j, weeksIn)).asleep })).filter((x) => x.v != null);
    const line = (key, dash = (i) => i >= 2) => all.map((j, i) => ({ name: j.name, tone: tones.get(j.name), kind: 'line', dashed: dash(i), withDots: true, points: nightWeeks(j, key) })).filter((x) => x.points.length >= 2);
    const asleep = line('asleep');
    const hr = [...line('lowestHr'), ...line('morningHr').map((x) => ({ ...x, dashed: true }))];
    const noAsleep = all.filter((j) => !j.current && nightWeeks(j, 'asleep').length < 2 && nightWeeks(j, 'inBed').length >= 2).map((j) => j.name);
    return (_jsxs(_Fragment, { children: [_jsx(Card, { title: "Sleep and heart vs before", children: _jsxs("p", { style: { margin: 0 }, children: [asleepNow != null ? _jsxs(_Fragment, { children: ["First ", weeksIn, " ", weeksIn === 1 ? 'week' : 'weeks', " of this restart: ", _jsx("b", { children: fmt(asleepNow, 1, 'h') }), " asleep a night."] }) : _jsx(_Fragment, { children: "No Oura nights since the restart yet." }), others.map(({ j, v }) => _jsxs("span", { children: [" At the same point ", j.name, " was ", _jsx("b", { children: fmt(v, 1, 'h') }), "."] }, j.name))] }) }), _jsx(Card, { title: "Hours asleep, by week since each start", note: `Weeks with 3 or more nights.${noAsleep.length ? ` ${noAsleep.join(' and ')} only has time in bed (the sleep app then couldn't tell asleep from awake), so it is in the table but not here.` : ''}`, children: asleep.length ? (_jsxs(_Fragment, { children: [_jsx(SeriesChart, { label: "Hours asleep by week since each start", series: asleep, xFormat: (x) => `week ${x + 1}`, yFormat: (v) => v.toFixed(1), unit: "h", yLines: [{ y: 7, label: '7 h' }], height: 200 }), _jsx(Legend, { items: asleep.map((x) => ({ name: x.name, tone: x.tone })) })] })) : _jsx("p", { class: "muted small", children: "Not enough nights yet." }) }), _jsx(Card, { title: "First 12 weeks of each journey", note: "Now and 2019 on come from your Oura ring (lowest heart rate overnight). Earlier years come from the History tab (sleep app, heart rate taken by phone on waking). The two heart rates are measured differently, so compare each only with its own kind. BP needs 3 or more readings.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), sums.map(({ j }) => _jsx("th", { class: "num", children: j.name }, j.name))] }) }), _jsx("tbody", { children: SLEEP_ROWS.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.label }), sums.map(({ j, s: x }, i) => _jsx("td", { class: "num", children: i === 0 ? _jsx("b", { children: r.get(x) }) : r.get(x) }, j.name))] }, r.label))) })] }) }) }), _jsx(Card, { title: "Heart rate across each journey", note: "Weekly average. Solid = Oura's lowest overnight; dashed = taken by phone on waking. Look at the slope, not the level: falling usually means fitter and lighter.", children: hr.length ? (_jsxs(_Fragment, { children: [_jsx(SeriesChart, { label: "Weekly heart rate by week since each start", series: hr, xFormat: (x) => `week ${x + 1}`, yFormat: (v) => v.toFixed(0), unit: "bpm", height: 200 }), _jsx(Legend, { items: hr.map((x) => ({ name: x.name, tone: x.tone })) })] })) : _jsx("p", { class: "muted small", children: "Not enough nights yet." }) })] }));
}
function WeightJourneys() {
    const { model } = useApp();
    const [view, setView] = useState('restart');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const today = todayIso();
    const start = view === 'restart' ? s.ketoRestart : s.journeyStart;
    if (!start) {
        return _jsxs("div", { class: "card muted", children: ["Set your ", view === 'restart' ? 'latest restart' : 'journey start', " date in Settings to compare journeys."] });
    }
    const drinks = drinksByDay(model.food.drinks);
    const now = withDrinks(fromTracking(model.days, start, 'Now'), drinks);
    const past = fromHistory(model.history).map((j) => withDrinks(j, drinks));
    const all = [now, ...past];
    const n = Math.max(0, daysBetween(start, today));
    const series = all.map((j, i) => ({
        name: j.current ? 'Now' : j.name,
        tone: TONES[i % TONES.length],
        kind: 'line',
        dashed: !j.current && i >= 2,
        points: view === 'restart' ? byDay(j, 84) : byWeek(j),
        gap: view === 'restart' ? 21 : 6,
    }));
    const nowChange = atDay(now, n);
    return (_jsxs(_Fragment, { children: [_jsx(Card, { title: "Where you are vs before", right: _jsxs("div", { class: "seg", role: "group", "aria-label": "View", children: [_jsx("button", { "aria-pressed": view === 'restart' ? 'true' : 'false', onClick: () => setView('restart'), children: "From restart" }), _jsx("button", { "aria-pressed": view === 'journey' ? 'true' : 'false', onClick: () => setView('journey'), children: "From journey start" })] }), children: _jsxs("p", { style: { margin: 0 }, children: ["Day ", _jsx("b", { children: n }), " ", view === 'restart' ? 'of the restart' : 'of this journey', ": ", _jsx("b", { children: signed(nowChange, 1, 'kg') }), " from the first days' average.", past.map((j) => _jsxs("span", { children: [" At the same point ", j.name, " was ", _jsx("b", { children: signed(atDay(j, n), 1, 'kg') }), "."] }, j.name))] }) }), _jsxs(Card, { title: "Weight change since each start", note: view === 'restart' ? 'Change from each start\'s days 0–2 average, by day (first 84 days).' : 'Change from each journey\'s first-week average, by week.', children: [_jsx(SeriesChart, { label: "Weight change since each journey's start", series: series, xLines: [{ x: 0 }], xFormat: (x) => (view === 'restart' ? `day ${x}` : `week ${x}`), yFormat: (v) => v.toFixed(1), unit: "kg", zero: true, height: 220 }), _jsx(Legend, { items: series.map((x) => ({ name: x.name, tone: x.tone })) })] }), past.length ? (_jsx(Card, { title: "What was different", note: "Each earlier journey's first 6 months against your last 28 days. Food figures use days with 500+ kcal logged; drink figures use days with drinks logged.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), " ", past.map((j) => _jsx("th", { class: "num", children: j.name }, j.name)), _jsx("th", { class: "num", children: "Last 28 days" })] }) }), _jsx("tbody", { children: HABIT_ROWS.map((r) => {
                                    const cur = habits(lastDays(now, today));
                                    const show = (h) => (r.signed ? signed(r.get(h), r.dp, r.unit) : fmt(r.get(h), r.dp, r.unit));
                                    return (_jsxs("tr", { children: [_jsx("td", { children: r.label }), past.map((j) => _jsx("td", { class: "num", children: show(habits(firstMonths(j))) }, j.name)), _jsx("td", { class: `num ${r.signed ? tone(r.get(cur)) : ''}`, children: _jsx("b", { children: show(cur) }) })] }, r.label));
                                }) })] }) }) })) : (_jsx(Card, { title: "Add your earlier journeys", children: _jsxs("p", { class: "small", style: { margin: 0 }, children: ["Earlier journeys come from a tab called ", _jsx("b", { children: "History" }), " in your sheet, one row per day, with these columns: ", HISTORY_COLUMNS.join(', '), ". Only Journey, Date and Weight are needed; the sleep and heart columns are optional. Name each journey in the Journey column (for example 2020), and it appears here."] }) })), _jsx(Card, { title: "Your journeys", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Journey" }), _jsx("th", { children: "Start" }), _jsx("th", { class: "num", children: "Ran" }), _jsx("th", { class: "num", children: "Change" })] }) }), _jsx("tbody", { children: all.map((j) => {
                                    const w = j.days.filter((d) => d.weight != null);
                                    const span = w.length ? daysBetween(j.start, w[w.length - 1].date) : 0;
                                    return (_jsxs("tr", { children: [_jsx("td", { children: j.current ? 'Now' : j.name }), _jsx("td", { children: j.current ? shortDate(j.start) : monthYear(j.start) }), _jsx("td", { class: "num", children: span >= 70 ? `${Math.round(span / 30.4)} mo` : `${Math.round(span / 7)} wks` }), _jsx("td", { class: `num ${tone(atDay(j, span))}`, children: signed(atDay(j, span), 1, 'kg') })] }, j.name));
                                }) })] }) }) })] }));
}
