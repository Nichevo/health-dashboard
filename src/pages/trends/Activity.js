import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso, weekStart } from '../../data/dates';
import { activityDays, activityWeekly, eveningWalkDays, latestVo2, walkMinutesByDay, walkSleep } from '../../calc/oura';
import { activityTargets, strengthLevels } from '../../calc/exerciseModel';
import { mean } from '../../calc/stats';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Calendar, ViewSwitch, useCalendarView } from '../../ui/Calendar';
import { Card, Meter, NoOura, RangePicker, dayX, useChartRange, xDate } from './common';
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export function ActivityTopic() {
    const { model } = useApp();
    const [weekBack, setWeekBack] = useState(0);
    const range = useChartRange('6M');
    const [cal, setCal] = useCalendarView('walking');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    if (!model.oura.days.length && !model.oura.workouts.length)
        return _jsx(NoOura, {});
    const s = model.settings;
    const lv = activityTargets(model.exercise, s);
    const targets = { walkMin: lv.walkTargetMin, steps: lv.stepsTarget };
    const today = todayIso();
    const yesterday = addDays(today, -1);
    const walks = walkMinutesByDay(model.oura.workouts);
    const evening = eveningWalkDays(model.oura.workouts);
    const gridFrom = addDays(weekStart(today), -26 * 7);
    const rangeFrom = range.from(today);
    const firstOura = [...model.oura.byDate.keys()].sort()[0] ?? gridFrom;
    const from = rangeFrom ? (rangeFrom < gridFrom ? weekStart(rangeFrom) : gridFrom) : weekStart(firstOura < gridFrom ? firstOura : gridFrom);
    const days = activityDays(model.oura.byDate, walks, model.byDate, from, today, targets);
    const byDate = new Map(days.map((d) => [d.date, d]));
    const todayRow = byDate.get(today);
    // Averages use complete days only: today is still going.
    const last7 = days.filter((d) => d.date > addDays(yesterday, -7) && d.date <= yesterday);
    const prev7 = days.filter((d) => d.date > addDays(yesterday, -14) && d.date <= addDays(yesterday, -7));
    const walkAvg = mean(last7.map((d) => d.walkMin));
    const walkPrev = mean(prev7.map((d) => d.walkMin));
    const stepsAvg = mean(last7.map((d) => d.steps).filter((v) => v != null));
    const eveningCount = last7.filter((d) => evening.has(d.date)).length;
    const vo2 = latestVo2(model.oura.days);
    const strength = strengthLevels(model.exercise, today).filter((x) => x.target != null && x.target > 0);
    const gridStart = addDays(weekStart(today), -7 * weekBack);
    const gridDays = Array.from({ length: 7 }, (_, i) => byDate.get(addDays(gridStart, i)) ?? null);
    const weeks = activityWeekly(days.filter((d) => d.date <= yesterday && d.date >= (rangeFrom ? weekStart(rangeFrom) : '')), targets);
    const daily = days.filter((d) => d.date <= yesterday && d.date >= rangeFrom);
    const walkPoints = range.daily
        ? daily.map((d) => ({ x: dayX(d.date), y: d.walkMin }))
        : weeks.filter((w) => w.walkMin != null).map((w) => ({ x: dayX(w.week), y: w.walkMin, faded: w.days < 4 }));
    const stepPoints = range.daily
        ? daily.filter((d) => d.steps != null).map((d) => ({ x: dayX(d.date), y: d.steps }))
        : weeks.filter((w) => w.steps != null).map((w) => ({ x: dayX(w.week), y: w.steps }));
    const per = range.daily ? 'day' : 'week';
    // Walking for the calendar: every day Oura synced, a year back.
    const walkCal = new Map(activityDays(model.oura.byDate, walks, model.byDate, addDays(today, -371), yesterday, targets).filter((d) => model.oura.byDate.has(d.date) || d.walkMin > 0).map((d) => [d.date, d.walkMin]));
    const ws = walkSleep(model.oura.byDate, walks, evening, s.baselineStart ?? addDays(today, -120), addDays(today, -2));
    const cell = (d, hit, text) => {
        if (!d || d.date > today)
            return _jsx("div", { class: "c future" });
        const h = hit(d);
        return _jsx("div", { class: `c ${h}${d.date === today ? ' today' : ''}`, title: text(d), children: h === 'none' ? '' : text(d) });
    };
    return (_jsxs(_Fragment, { children: [_jsx(Card, { title: "Today vs targets", note: "Today is still going, so walking and steps are so far, up to the last Oura sync.", right: _jsx("a", { class: "small", href: "#/exercise", children: "Exercise \u203A" }), children: _jsxs("div", { class: "stack", children: [_jsx(Meter, { label: "Walking", source: "Oura walks", value: todayRow.walkMin, target: targets.walkMin, unit: "min" }), _jsx(Meter, { label: "Steps", source: "Oura", value: todayRow.steps, target: targets.steps, unit: "" }), strength.map((x) => _jsx(Meter, { label: x.label, source: "logged", value: x.actual, target: x.target, unit: x.unit }, x.key))] }) }), _jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Walking, 7-day average", value: fmt(walkAvg, 0, 'min'), sub: `${last7.filter((d) => d.walkMin >= targets.walkMin).length} of 7 days hit ${targets.walkMin} · ${signed(walkAvg != null && walkPrev != null ? walkAvg - walkPrev : null, 0)} vs 7 before`, subClass: "" }), _jsx(Tile, { label: "Steps, 7-day average", value: fmt(stepsAvg, 0), sub: `${last7.filter((d) => d.steps != null && d.steps >= targets.steps).length} of 7 days hit ${fmt(targets.steps, 0)}` }), _jsx(Tile, { label: "Evening walks", value: `${eveningCount} of 7`, sub: "days with a walk from 17:00" }), _jsx(Tile, { label: "VO2max", value: vo2 ? fmt(vo2.value, 0) : '–', sub: vo2 ? `${shortDate(vo2.date)} · avg of 30 before ${fmt(vo2.prior30, 1)}` : 'No estimate yet' })] }), _jsx(Card, { title: weekBack === 0 ? 'Targets hit this week' : `Week of ${shortDate(gridStart)}`, right: _jsxs("div", { class: "seg", role: "group", "aria-label": "Week", children: [_jsx("button", { "aria-label": "Earlier week", onClick: () => setWeekBack(Math.min(weekBack + 1, 25)), children: "\u2039" }), _jsx("button", { "aria-label": "Later week", disabled: weekBack === 0, onClick: () => setWeekBack(Math.max(weekBack - 1, 0)), children: "\u203A" })] }), note: "Dark = hit, light = part, grey = missed, dashed = no data or still to come. Today has an orange outline.", children: _jsxs("div", { class: "heat", children: [_jsx("span", {}), DAYS.map((d, i) => _jsx("span", { class: "h", children: d }, i)), _jsx("span", { children: "Walking" }), gridDays.map((d, i) => _jsx("span", { children: cell(d, (x) => x.walk, (x) => fmt(x.walkMin, 0)) }, i)), _jsx("span", { children: "Steps" }), gridDays.map((d, i) => _jsx("span", { children: cell(d, (x) => x.stepsHit, (x) => (x.steps == null ? '' : `${Math.round(x.steps / 1000)}k`)) }, i)), _jsx("span", { children: "Strength" }), gridDays.map((d, i) => _jsx("span", { children: cell(d, (x) => x.strength, (x) => (x.strengthTotal ? `${x.strengthDone}/${x.strengthTotal}` : '')) }, i))] }) }), _jsxs("div", { class: "card-title", style: { marginTop: '4px' }, children: [_jsx("h2", { children: "Walking and steps" }), _jsx(RangePicker, { id: range.id, setId: range.setId })] }), _jsxs("div", { class: "two-col", children: [_jsx(Card, { title: cal ? 'Walking, day by day' : `Walking by ${per}`, right: _jsx(ViewSwitch, { calendar: cal, set: setCal }), note: cal ? `Minutes walked each day against your ${targets.walkMin} min target.` : range.daily ? `Minutes each day; dashed line is your ${targets.walkMin} min target.` : `Minutes a day; dashed line is your ${targets.walkMin} min target. Faded weeks have under 4 days of data.`, children: cal ? _jsx(Calendar, { label: "Walking calendar", values: walkCal, mode: { kind: 'target', target: targets.walkMin }, today: today, unit: "min" }) : _jsx(SeriesChart, { label: `Walking minutes a day by ${per}`, series: [{ name: 'Walking', tone: 's1', kind: 'bars', points: walkPoints }], yLines: [{ y: targets.walkMin }], xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0), unit: "min", zero: true, height: 180, dayLink: range.daily }) }), _jsx(Card, { title: `Steps by ${per}`, note: `Steps a day; dashed line is ${fmt(targets.steps, 0)}.`, children: _jsx(SeriesChart, { label: `Steps a day by ${per}`, series: [{ name: 'Steps', tone: 's4', kind: 'line', points: stepPoints, gap: range.daily ? 2 : 14, withDots: range.daily }], yLines: [{ y: targets.steps }], xFormat: xDate, xDates: true, yFormat: (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(0)), height: 180, dayLink: range.daily }) })] }), _jsx(Card, { title: "Walking and that night's sleep", note: "Plain averages, with weekday, season and trips not taken out, so a small gap is a lead, not a finding. Set it up as a test to know for sure.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Days with\u2026" }), _jsx("th", { class: "num", children: "Days" }), _jsx("th", { class: "num", children: "Sleep score" }), _jsx("th", { class: "num", children: "HRV" }), _jsx("th", { class: "num opt", children: "Fall asleep" }), _jsx("th", { class: "num opt", children: "Stress" })] }) }), _jsx("tbody", { children: ws.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.label }), _jsx("td", { class: "num", children: r.days }), _jsx("td", { class: "num", children: fmt(r.score, 1) }), _jsx("td", { class: "num", children: fmt(r.hrv, 0) }), _jsx("td", { class: "num opt", children: fmt(r.latency, 0, 'min') }), _jsx("td", { class: "num opt", children: fmt(r.stress, 0, 'min') })] }, r.label))) })] }) }) })] }));
}
