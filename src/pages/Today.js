import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso } from '../data/dates';
import { fastSummary, foodSummary } from '../calc/summary';
import { bpPage, overLabel } from '../calc/bp';
import { rolling7, weightHeadline, weighIns } from '../calc/weight';
import { checkinAverage } from '../calc/today';
import { LogForm } from './Log';
import { LineChart } from '../ui/LineChart';
import { StatusBar } from '../ui/StatusBar';
import { Tile } from '../ui/Tile';
import { fmt, monthYear, signed, tone } from '../ui/format';
import { eventBands } from '../ui/bands';
import { ReviewsLine } from './WeekCard';
import { FastTodayCard } from './Fast';
import { IconSettings } from '../ui/icons';
import { GoalsCard } from './Goals';
import { PlanTodayCard } from './Plan';
import { HeadsUpCard, LearnCard, TodoCard } from './TodayParts';
// Today, in one order every day: heads-up (only when needed), the plan, one
// To do list, the fast; then how you're doing, tests and findings, your week.
// On wide screens heads-up, to-dos and the fast sit in the side menu instead
// (see RightNow), and the Log form sits on the right.
export function TodayPage() {
    const { model } = useApp();
    const today = todayIso();
    if (!model) {
        return (_jsxs("div", { class: "page", children: [_jsx("h1", { children: "Today" }), _jsx(StatusBar, {})] }));
    }
    const s = model.settings;
    const w = weighIns(model.days, s.journeyStart);
    const head = weightHeadline(w, { goalKg: s.goalKg, paceKgPerWeek: s.goalPaceKgPerWeek, journeyStart: s.journeyStart });
    const last30 = rolling7(w).filter((p) => p.date >= addDays(today, -30));
    const fast = fastSummary(model.days, today, s.fastGoalHours);
    const food = foodSummary(model.days, today);
    const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
    const bp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).last7;
    const bpOver = overLabel(bp);
    const mood = checkinAverage(model, 'mood', today);
    const energy = checkinAverage(model, 'energy', today);
    const weight = head.avg7 != null && (_jsxs("a", { href: "#/trends/weight", class: "stack", style: { color: 'inherit', gap: '4px' }, children: [_jsx("div", { class: "small muted", style: { fontWeight: 500 }, children: "Weight, 7-day average" }), _jsxs("div", { class: "row", style: { alignItems: 'baseline', flexWrap: 'wrap' }, children: [_jsx("span", { class: "big", children: fmt(head.avg7, 1, 'kg') }), _jsxs("span", { class: `${tone(head.avg7Change)}`, style: { fontWeight: 600 }, children: [signed(head.avg7Change, 1), " vs week before"] })] }), _jsx(LineChart, { label: "Weight, last 30 days", points: last30.map((p) => ({ date: p.date, dot: p.kg, line: p.avg, breakBefore: p.breakBefore })), goal: s.goalKg, height: 110, unit: "kg", bands: eventBands(model.lifeEvents) }), _jsx("div", { class: "small muted", children: head.toGo == null ? 'Set a goal weight in Settings' : head.goalDate === 'reached' ? 'Goal reached' : `${fmt(head.toGo, 1)} kg to goal · on pace for ${monthYear(head.goalDate)}` })] }));
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { class: "between", style: { alignItems: 'flex-start' }, children: [_jsxs("div", { children: [_jsxs("div", { class: "muted small", style: { fontWeight: 500 }, children: [formatWithDay(today), " \u00B7 ", _jsx("a", { href: `#/day/${today}`, children: "See the whole day \u203A" })] }), _jsx("h1", { children: "Today" })] }), _jsx("a", { class: "btn quiet phone-only", href: "#/setup", "aria-label": "Settings", children: _jsx(IconSettings, {}) })] }), _jsx(StatusBar, {}), _jsxs("div", { class: "today", children: [_jsxs("div", { class: "stack", style: { gap: '14px' }, children: [_jsx("div", { class: "phone-now", children: _jsx(HeadsUpCard, { model: model }) }), _jsx(PlanTodayCard, { model: model }), _jsx("div", { class: "phone-now", children: _jsx(TodoCard, { model: model }) }), _jsx("div", { class: "phone-now", children: _jsx(FastTodayCard, { model: model, note: fast.count ? `7-day average ${fmt(fast.avg, 1, 'h')} · ${fast.hitGoal} of ${fast.count} hit ${s.fastGoalHours} h` : undefined }) }), _jsx("div", { class: "section-label", style: { marginTop: '6px' }, children: "How you're doing" }), _jsx(GoalsCard, { model: model, top: weight || undefined }), _jsxs("div", { class: "tiles three", children: [_jsx(Tile, { label: "Carbs", value: fmt(food.avgCarbs, 0, 'g'), sub: `7-day avg · ketosis ${fmt(food.avgKetosis, 1)}${food.avgKetosisPpm != null ? ` (${fmt(food.avgKetosisPpm, 0)} ppm)` : ''}` }), _jsx(Tile, { label: "BP", value: bp.sys != null ? `${fmt(bp.sys, 0)}/${fmt(bp.dia, 0)}` : '–', sub: !bp.sets ? 'No readings in 7 days' : bpOver ? '7-day avg · at or above limit' : `7-day avg · below ${limits.sys}/${limits.dia}`, subClass: !bp.sets ? '' : bpOver ? 'bad' : 'good' }), _jsx(Tile, { label: "Feeling", value: mood ? fmt(mood.avg, 1) : '–', sub: mood ? `7-day mood · energy ${energy ? fmt(energy.avg, 1) : '–'}` : 'From your check-ins' })] }), _jsx(LearnCard, { model: model }), _jsx(ReviewsLine, { model: model })] }), _jsxs("aside", { class: "side", "aria-label": "Log today", children: [_jsx("h2", { style: { margin: '0 0 10px' }, children: "Log" }), _jsx(LogForm, { date: today, compact: true })] })] })] }));
}
