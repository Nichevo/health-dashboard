import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso, weekStart } from '../data/dates';
import { BMI_ZONES, bmiHeadline, bmiWeekly, rolling7, weightHeadline, weighIns } from '../calc/weight';
import { mean } from '../calc/stats';
import { LineChart } from '../ui/LineChart';
import { StatusBar } from '../ui/StatusBar';
import { Tile } from '../ui/Tile';
import { fmt, monthYear, shortDate, signed, tone } from '../ui/format';
import { SleepTopic } from './trends/Sleep';
import { ActivityTopic } from './trends/Activity';
import { HeartTopic } from './trends/Heart';
import { BpTopic } from './trends/Bp';
import { JourneysTopic } from './trends/Journeys';
import { FoodTopic } from './trends/Food';
import { HistamineTopic } from './trends/Histamine';
import { PortionsTopic } from './trends/Portions';
import { FastingTopic } from './trends/Fasting';
import { DrinksTopic } from './trends/Drinks';
import { SupplementsTopic } from './trends/Supplements';
import { GlucoseTopic } from './trends/Glucose';
import { LabsTopic } from './trends/Labs';
import { FeelTopic } from './trends/Feel';
import { AllergyTopic } from './trends/Allergy';
import { PatternsTopic } from './trends/Patterns';
import { eventBands } from '../ui/bands';
import { TopicWarnings } from './Warnings';
import { WeightTrendCard } from './trends/WeightTrend';
import { modelPins } from '../calc/pins';
import { TOPIC_OUTCOME, WhatChangesLink } from './WhatChanges';
const PAGES = {
    weight: () => _jsx(WeightTopic, {}),
    journeys: JourneysTopic,
    sleep: SleepTopic,
    activity: ActivityTopic,
    heart: HeartTopic,
    bp: BpTopic,
    food: FoodTopic,
    histamine: HistamineTopic,
    portions: PortionsTopic,
    fasting: FastingTopic,
    drinks: DrinksTopic,
    supplements: SupplementsTopic,
    glucose: GlucoseTopic,
    labs: LabsTopic,
    feel: FeelTopic,
    allergy: AllergyTopic,
    patterns: PatternsTopic,
};
export const TOPICS = [
    { id: 'weight', label: 'Weight and BMI', group: 'Body' },
    { id: 'sleep', label: 'Sleep', group: 'Body' },
    { id: 'activity', label: 'Activity', group: 'Body' },
    { id: 'heart', label: 'Heart rate', group: 'Body' },
    { id: 'bp', label: 'Blood pressure', group: 'Body' },
    { id: 'labs', label: 'Blood tests', group: 'Body' },
    { id: 'feel', label: 'How you feel', group: 'Body' },
    { id: 'allergy', label: 'Allergy', group: 'Body' },
    { id: 'patterns', label: 'Weekdays and seasons', group: 'Body' },
    { id: 'journeys', label: 'Past journeys', group: 'Body' },
    { id: 'food', label: 'Food', group: 'Food' },
    { id: 'histamine', label: 'Histamine and FODMAP', group: 'Food' },
    { id: 'portions', label: 'Portions', group: 'Food' },
    { id: 'fasting', label: 'Fasting', group: 'Food' },
    { id: 'drinks', label: 'Drinks', group: 'Food' },
    { id: 'supplements', label: 'Supplements', group: 'Food' },
    { id: 'glucose', label: 'Glucose (CGM)', group: 'Food' },
];
const RANGES = [
    { id: '1M', days: 30 },
    { id: '3M', days: 91 },
    { id: '1Y', days: 365 },
    { id: 'All', days: 0 },
];
const GROUPS = ['Body', 'Food'];
export function TrendsPage({ topic }) {
    const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];
    const shown = TOPICS.filter((t) => t.group === current.group);
    const first = (g) => TOPICS.find((t) => t.group === g).id;
    const P = PAGES[current.id];
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { class: "row", style: { gap: '10px', alignItems: 'center' }, children: [_jsx("a", { class: "btn", href: "#/insights", "aria-label": "Back to Insights", children: "\u2039" }), _jsx("h1", { style: { margin: 0 }, children: current.label })] }), _jsx(StatusBar, {}), _jsxs("div", { class: "group-switch", role: "navigation", "aria-label": "Body, food or tests", children: [GROUPS.map((g) => _jsx("a", { href: `#/trends/${first(g)}`, "aria-current": g === current.group ? 'page' : undefined, children: g }, g)), _jsx("a", { href: "#/tests", children: "Tests" })] }), _jsx("div", { class: "topics-chips", role: "navigation", "aria-label": "Topics", children: shown.map((t) => _jsx("a", { href: `#/trends/${t.id}`, "aria-current": t.id === current.id ? 'page' : undefined, children: t.label }, t.id)) }), _jsx("div", { class: "trends", children: _jsxs("div", { class: "stack", style: { gap: '14px', minWidth: 0 }, children: [_jsx(TopicWarnings, { topic: current.id }), _jsx(P, {}), TOPIC_OUTCOME[current.id] && _jsx(WhatChangesLink, { outcome: TOPIC_OUTCOME[current.id] })] }) })] }));
}
function weekly(days) {
    const by = new Map();
    for (const d of days)
        by.set(weekStart(d.date), [...(by.get(weekStart(d.date)) ?? []), d]);
    const rows = [];
    const pick = (ds, k) => ds.map((d) => d.f[k]).filter((v) => typeof v === 'number');
    for (const [week, ds] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const kg = pick(ds, 'weight').filter((v) => v >= 40 && v <= 200);
        const logged = ds.filter((d) => typeof d.f.calories === 'number' && d.f.calories >= 500);
        const r = {
            week,
            avgKg: mean(kg),
            change: null,
            weighIns: kg.length,
            daysLogged: logged.length,
            kcal: mean(pick(logged, 'calories')),
            carbs: mean(pick(logged, 'carbs')),
            protein: mean(pick(logged, 'protein')),
            fat: mean(pick(logged, 'fat')),
            ketosis: mean(pick(ds, 'ketosis')),
            ketosisPpm: mean(pick(ds, 'ketosisPpm')),
        };
        if (!r.weighIns && !r.daysLogged && r.ketosis == null)
            continue;
        const prev = rows[rows.length - 1];
        if (prev?.avgKg != null && r.avgKg != null && prev.week === addDays(week, -7))
            r.change = r.avgKg - prev.avgKg;
        rows.push(r);
    }
    return rows.reverse();
}
function WeightTopic() {
    const { model } = useApp();
    const [range, setRange] = useState('3M');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const today = todayIso();
    const all = weighIns(model.days);
    const journey = s.journeyStart ? all.filter((x) => x.date >= s.journeyStart) : all;
    const head = weightHeadline(journey, { goalKg: s.goalKg, paceKgPerWeek: s.goalPaceKgPerWeek, journeyStart: s.journeyStart });
    const sinceRestart = s.ketoRestart ? all.filter((x) => x.date >= s.ketoRestart) : [];
    const days = RANGES.find((r) => r.id === range).days;
    const from = days ? addDays(today, -days) : '';
    const points = rolling7(all).filter((p) => p.date >= from);
    const bmiWeeks = s.heightM ? bmiWeekly(all, s.heightM) : [];
    const bmiHead = s.heightM ? bmiHeadline(bmiWeeks, s.heightM, head.latest?.kg) : null;
    const weeks = weekly(model.days).slice(0, 26);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "7-day average", value: fmt(head.avg7, 1, 'kg'), sub: `${signed(head.avg7Change, 1)} vs week before`, subClass: tone(head.avg7Change) }), _jsx(Tile, { label: "Lost since journey start", value: fmt(head.lostSinceStart, 1, 'kg'), sub: head.first ? `From ${fmt(head.first.kg, 1)} kg on ${shortDate(head.first.date)}` : 'Set journey start in Settings' }), _jsx(Tile, { label: "Lost since restart", value: sinceRestart.length && head.latest ? fmt(sinceRestart[0].kg - head.latest.kg, 1, 'kg') : '–', sub: s.ketoRestart ? `Since ${shortDate(s.ketoRestart)}` : 'Set restart date in Settings' }), _jsx(Tile, { label: "Goal date", value: head.goalDate === 'reached' ? 'Reached' : monthYear(head.goalDate), sub: head.toGo != null ? `${fmt(head.toGo, 1)} kg to go at ${s.goalPaceKgPerWeek} kg/week` : 'Set goal weight in Settings' })] }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Weight" }), _jsx("div", { class: "seg", role: "group", "aria-label": "Range", children: RANGES.map((r) => _jsx("button", { "aria-pressed": range === r.id ? 'true' : 'false', onClick: () => setRange(r.id), children: r.id }, r.id)) })] }), _jsx(LineChart, { label: "Weight with 7-day average", points: points.map((p) => ({ date: p.date, dot: p.kg, line: p.avg, breakBefore: p.breakBefore })), goal: s.goalKg, unit: "kg", bands: eventBands(model.lifeEvents), pins: modelPins(model) }), _jsxs("div", { class: "legend", children: [_jsxs("span", { children: [_jsx("i", { class: "dot" }), "Weigh-ins"] }), _jsxs("span", { children: [_jsx("i", {}), "7-day average"] }), s.goalKg != null && _jsxs("span", { children: [_jsx("i", { class: "goal" }), "Goal"] })] })] }), _jsx(WeightTrendCard, { model: model }), bmiHead ? (_jsxs("div", { class: "two-col", children: [_jsxs("div", { class: "card", children: [_jsx("h2", { children: "BMI by week" }), _jsx(LineChart, { dayLink: false, label: "Weekly BMI", points: bmiWeeks.filter((b) => b.week >= from).map((b, i, arr) => ({ date: b.week, line: b.bmi, breakBefore: i > 0 && addDays(arr[i - 1].week, 35) < b.week })), goal: 25, zones: BMI_ZONES, format: (n) => n.toFixed(1), height: 200 }), _jsx("div", { class: "small muted", children: "Shading shows the standard adult BMI ranges: under 18.5 underweight, 18.5 to 25 healthy, 25 to 30 overweight, then obese classes I to III. The dashed line is BMI 25. BMI can't tell fat from muscle, so read it alongside body fat." })] }), _jsxs("div", { class: "stack", children: [_jsx(Tile, { label: "BMI, latest week", value: fmt(bmiHead.latest?.bmi, 1), sub: `${bmiHead.band} · ${signed(bmiHead.change4w, 1)} on 4 weeks before` }), _jsx(Tile, { label: "To the next band down", value: bmiHead.toNextBand ? fmt(bmiHead.toNextBand.kg, 1, 'kg') : '–', sub: bmiHead.toNextBand?.band ?? 'Healthy or below' }), _jsx(Tile, { label: "To a healthy BMI (under 25)", value: bmiHead.toHealthy != null ? fmt(bmiHead.toHealthy, 1, 'kg') : 'There' })] })] })) : (_jsx("div", { class: "card muted", children: "Add your height in Settings to see BMI." })), _jsxs("div", { class: "card", children: [_jsx("h2", { style: { marginBottom: '8px' }, children: "Week by week" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week of" }), _jsx("th", { children: "Avg kg" }), _jsx("th", { children: "Change" }), _jsx("th", { class: "opt", children: "Weigh-ins" }), _jsx("th", { children: "Days logged" }), _jsx("th", { children: "kcal" }), _jsx("th", { children: "Carbs" }), _jsx("th", { class: "opt", children: "Protein" }), _jsx("th", { class: "opt", children: "Fat" }), _jsx("th", { children: "Ketosis" }), _jsx("th", { class: "opt", children: "ppm" })] }) }), _jsx("tbody", { children: weeks.map((w) => (_jsxs("tr", { children: [_jsx("td", { children: shortDate(w.week) }), _jsx("td", { children: fmt(w.avgKg, 1) }), _jsx("td", { class: tone(w.change), children: signed(w.change, 1) }), _jsx("td", { class: "opt", children: w.weighIns }), _jsx("td", { children: w.daysLogged }), _jsx("td", { children: fmt(w.kcal, 0) }), _jsx("td", { children: fmt(w.carbs, 0) }), _jsx("td", { class: "opt", children: fmt(w.protein, 0) }), _jsx("td", { class: "opt", children: fmt(w.fat, 0) }), _jsx("td", { children: fmt(w.ketosis, 1) }), _jsx("td", { class: "opt", children: fmt(w.ketosisPpm, 0) })] }, w.week))) })] }) })] })] }));
}
