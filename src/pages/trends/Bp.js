import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { modelPins } from '../../calc/pins';
import { addDays, todayIso } from '../../data/dates';
import { bpPage, bpSets, overLabel } from '../../calc/bp';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { dayDate, fmt, shortDate } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { eventBands } from '../../ui/bands';
const pair = (a) => (a.sys != null && a.dia != null ? `${fmt(a.sys, 0)}/${fmt(a.dia, 0)}` : '–');
function Pair({ a, limits }) {
    if (a.sys == null || a.dia == null)
        return _jsx(_Fragment, { children: "\u2013" });
    return (_jsxs(_Fragment, { children: [_jsx("span", { class: a.sys >= limits.sys ? 'bad' : '', children: fmt(a.sys, 0) }), "/", _jsx("span", { class: a.dia >= limits.dia ? 'bad' : '', children: fmt(a.dia, 0) })] }));
}
export function BpTopic() {
    const { model } = useApp();
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const today = todayIso();
    const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
    const p = bpPage(model.days, today, { limits, baselineStart: s.bpBaselineStart, baselineEnd: s.bpBaselineEnd, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule });
    if (!p.latest)
        return _jsx("div", { class: "card muted", children: "No blood pressure readings yet. Add them in the Log, or in the BP columns of the Tracking tab." });
    const over = overLabel(p.last7);
    const from = addDays(today, -90);
    const sets = bpSets(model.days).filter((x) => x.date >= from);
    const pts = (when, k) => sets.filter((x) => x.when === when).map((x) => ({ x: dayX(x.date), y: x[k] }));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "7-day average", value: pair(p.last7), sub: over ? `${over} at or above ${limits.sys}/${limits.dia} · ${p.last7.sets} sets` : `Below ${limits.sys}/${limits.dia} · ${p.last7.sets} sets`, subClass: over ? 'bad' : p.last7.sets ? 'good' : '' }), _jsx(Tile, { label: "Latest", value: pair(p.latest), sub: `${dayDate(p.latest.date)}, ${p.latest.when}` }), _jsx(Tile, { label: "Morning, 14 days", value: pair(p.morning14), sub: `Evening ${pair(p.evening14)}` }), _jsx(Tile, { label: "Pulse, 7-day average", value: fmt(p.last7.pulse, 0, 'bpm'), sub: "seated at rest" })] }), _jsxs(Card, { title: "Next reading", children: [_jsxs("div", { children: [p.schedule.dueToday
                                ? _jsx("b", { children: "Due this morning." })
                                : p.schedule.target > 0 && p.schedule.mornings >= p.schedule.target ? _jsx("b", { class: "good", children: "Done for this week." })
                                    : p.schedule.nextDue ? _jsxs("b", { children: ["Next: ", dayDate(p.schedule.nextDue), "."] }) : _jsx("b", { children: "Not due today." }), ' ', p.schedule.target > 0 ? `This week: ${p.schedule.mornings} of ${p.schedule.target} planned mornings.` : ''] }), _jsxs("div", { class: "small", style: { marginTop: '4px' }, children: ["Plan: ", p.schedule.plan, "."] }), _jsx("div", { class: "small muted", style: { marginTop: '4px' }, children: "Before coffee, seated, two readings averaged. The schedule and limits are in Settings." })] }), _jsxs(Card, { title: "Daily readings", note: `Last 90 days. Filled = morning, open = evening. Dashed lines at ${limits.sys} and ${limits.dia}.`, children: [_jsx(SeriesChart, { label: "Daily blood pressure readings", series: [
                            { name: 'AM top', tone: 's1', kind: 'line', withDots: true, points: pts('morning', 'sys'), gap: 4 },
                            { name: 'AM bottom', tone: 's3', kind: 'line', withDots: true, points: pts('morning', 'dia'), gap: 4 },
                            { name: 'PM top', tone: 's1', kind: 'open', points: pts('evening', 'sys') },
                            { name: 'PM bottom', tone: 's3', kind: 'open', points: pts('evening', 'dia') },
                        ], yLines: [{ y: limits.sys, label: String(limits.sys) }, { y: limits.dia, label: String(limits.dia) }], bands: eventBands(model.lifeEvents), pins: modelPins(model), xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0), height: 220, dayLink: true }), _jsx(Legend, { items: [{ name: 'Top (systolic)', tone: 's1', kind: 'dot' }, { name: 'Bottom (diastolic)', tone: 's3', kind: 'dot' }, { name: 'Evening', tone: 's1', kind: 'open' }] })] }), _jsx(Card, { title: "By week", note: `Numbers at or above ${limits.sys} or ${limits.dia} are red.`, children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week of" }), _jsx("th", { class: "num", children: "Morning" }), _jsx("th", { class: "num", children: "Evening" }), _jsx("th", { class: "num", children: "Pulse" }), _jsx("th", { class: "num", children: "Sets" })] }) }), _jsxs("tbody", { children: [p.baseline && (_jsxs("tr", { children: [_jsxs("td", { children: [_jsx("b", { children: "Baseline" }), " ", _jsxs("span", { class: "muted small", children: [shortDate(p.baseline.start), "\u2013", shortDate(p.baseline.end)] })] }), _jsx("td", { class: "num", colSpan: 2, children: _jsx(Pair, { a: p.baseline, limits: limits }) }), _jsx("td", { class: "num", children: fmt(p.baseline.pulse, 0) }), _jsx("td", { class: "num", children: p.baseline.sets })] })), p.weeks.slice(0, 16).map((w) => (_jsxs("tr", { children: [_jsx("td", { children: shortDate(w.week) }), _jsx("td", { class: "num", children: _jsx(Pair, { a: w.morning, limits: limits }) }), _jsx("td", { class: "num", children: _jsx(Pair, { a: w.evening, limits: limits }) }), _jsx("td", { class: "num", children: fmt(w.all.pulse, 0) }), _jsx("td", { class: "num", children: w.all.sets })] }, w.week)))] })] }) }) })] }));
}
