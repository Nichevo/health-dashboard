import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { slowShifts } from '../../calc/shifts';
import { modelPins } from '../../calc/pins';
import { daysBetween, todayIso } from '../../data/dates';
import { compare, ketoCurves, ketoTable, monthly } from '../../calc/oura';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, monthYear, signed, tone } from '../../ui/format';
import { Card, NoOura, RangePicker, dayX, useChartRange, xMonth } from './common';
import { NormalChart } from './NormalChart';
import { Calendar, ViewSwitch, serialMap, useCalendarView } from '../../ui/Calendar';
import { eventBands } from '../../ui/bands';
import { isoToSerial } from '../../data/dates';
const TONES = ['s1', 's3', 's2', 's4'];
function curveSeries(curves) {
    // Newest start first, in the strongest colour.
    return [...curves].reverse().map((c, i) => ({ name: monthYear(c.start), tone: TONES[i % TONES.length], kind: 'line', points: c.points }));
}
export function HeartTopic() {
    const { model } = useApp();
    const range = useChartRange('3M');
    const [cal, setCal] = useCalendarView('heart-nights');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const days = model.oura.days;
    if (!days.length)
        return _jsx(NoOura, {});
    const s = model.settings;
    const today = todayIso();
    const starts = s.ketoStarts;
    const latest = starts[starts.length - 1];
    const end = days[days.length - 1].date;
    const night = compare(days, (d) => d.lowestHr, end);
    const day = compare(days, (d) => d.daytimeHr, end);
    const hrv = compare(days, (d) => d.hrv, end);
    const table = ketoTable(days, starts, today);
    const cur = table[0];
    const hrvBefore = latest ? compare(days, (d) => d.hrv, latest).now : null;
    const overnight = curveSeries(ketoCurves(days, starts, (d) => d.lowestHr, today));
    const daytime = curveSeries(ketoCurves(days, starts, (d) => d.daytimeHr, today));
    const mNight = monthly(days, (d) => d.lowestHr);
    const mDay = monthly(days, (d) => d.daytimeHr);
    const from = range.from(today);
    const rangeFrom = from ? isoToSerial(from) : 0;
    const nightly = (get) => days.flatMap((d) => { const v = get(d); return v == null ? [] : [{ x: dayX(d.date), y: v }]; });
    const lifeBands = eventBands(model.lifeEvents);
    const pins = modelPins(model);
    const shifts = slowShifts(model.oura.days, today);
    const markOf = (id) => shifts.filter((s) => s.id === id).map((s) => ({ x: dayX(s.from), label: `${s.up ? 'up' : 'down'} from here` }));
    const dayX0 = (x) => (x === 0 ? 'start' : `day ${x}`);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Lowest overnight HR", value: fmt(night.now, 0, 'bpm'), sub: cur ? `7-night avg · ${signed(night.now != null && cur.overnightBefore != null ? night.now - cur.overnightBefore : null, 1)} vs 28 days before the start` : `${signed(night.now != null && night.prev != null ? night.now - night.prev : null, 1)} vs 7 before`, subClass: tone(night.now != null && cur?.overnightBefore != null ? night.now - cur.overnightBefore : null) }), _jsx(Tile, { label: "Daytime HR", value: fmt(day.now, 0, 'bpm'), sub: cur ? `7-day avg · ${signed(day.now != null && cur.daytimeBefore != null ? day.now - cur.daytimeBefore : null, 1)} vs before the start` : '7-day average', subClass: tone(day.now != null && cur?.daytimeBefore != null ? day.now - cur.daytimeBefore : null) }), _jsx(Tile, { label: "Overnight HRV", value: fmt(hrv.now, 0, 'ms'), sub: hrvBefore != null ? `${signed(hrv.now != null ? hrv.now - hrvBefore : null, 1)} vs the week before the start` : '7-night average', subClass: tone(hrv.now != null && hrvBefore != null ? hrv.now - hrvBefore : null, false) }), _jsx(Tile, { label: "Days into the restart", value: latest ? String(Math.max(0, daysBetween(latest, today))) : '–', sub: latest ? `since ${monthYear(latest)}` : 'Add keto starts in Settings' })] }), _jsx(Card, { title: cal || range.daily ? 'Night by night' : 'Week by week', right: _jsxs("div", { class: "card-controls", children: [_jsx(ViewSwitch, { calendar: cal, set: setCal }), !cal && _jsx(RangePicker, { id: range.id, setId: range.setId })] }), note: cal ? 'Each night against the 60 nights before it. Tap a square to read it.' : undefined, children: _jsxs("div", { class: "two-col", children: [_jsxs("div", { children: [_jsx("div", { class: "small", style: { fontWeight: 600, marginBottom: '4px' }, children: "Overnight HRV" }), cal ? _jsx(Calendar, { label: "Overnight HRV calendar", values: serialMap(nightly((d) => d.hrv)), mode: { kind: 'normal', better: 'high' }, today: today, unit: "ms" }) : _jsx(NormalChart, { label: "Overnight HRV with your usual range", name: "HRV", history: nightly((d) => d.hrv), from: rangeFrom, daily: range.daily, per: "night", better: "high", unit: "ms", bands: lifeBands, pins: pins, marks: markOf('hrv') })] }), _jsxs("div", { children: [_jsx("div", { class: "small", style: { fontWeight: 600, marginBottom: '4px' }, children: "Lowest overnight heart rate" }), cal ? _jsx(Calendar, { label: "Lowest overnight heart rate calendar", values: serialMap(nightly((d) => d.lowestHr)), mode: { kind: 'normal', better: 'low' }, today: today, unit: "bpm" }) : _jsx(NormalChart, { label: "Lowest overnight heart rate with your usual range", name: "Lowest HR", history: nightly((d) => d.lowestHr), from: rangeFrom, daily: range.daily, per: "night", better: "low", unit: "bpm", tone: "s3", bands: lifeBands, pins: pins, marks: markOf('lowestHr') })] })] }) }), starts.length === 0 ? (_jsx("div", { class: "card muted", children: "Add your keto start dates in Settings (latest restart, plus earlier starts) to compare heart rate after each one." })) : (_jsxs(_Fragment, { children: [_jsxs("div", { class: "two-col", children: [_jsxs(Card, { title: "Overnight HR after each start", note: "Lowest overnight heart rate: 7-day average minus that start's own 28 days before. Below zero is lower (better).", children: [_jsx(SeriesChart, { label: "Change in lowest overnight heart rate after each keto start", series: overnight, xLines: [{ x: 0 }], yLines: [], xFormat: dayX0, yFormat: (n) => n.toFixed(0), unit: "bpm", zero: true, height: 190 }), _jsx(Legend, { items: overnight.map((s) => ({ name: s.name, tone: s.tone })) })] }), _jsxs(Card, { title: "Daytime HR after each start", note: "Awake average heart rate, same method. Lines stop where daytime data stops.", children: [_jsx(SeriesChart, { label: "Change in daytime heart rate after each keto start", series: daytime, xLines: [{ x: 0 }], xFormat: dayX0, yFormat: (n) => n.toFixed(0), unit: "bpm", zero: true, height: 190 }), _jsx(Legend, { items: daytime.map((s) => ({ name: s.name, tone: s.tone })) })] })] }), _jsx(Card, { title: "Keto starts compared", note: "Overnight = first 28 days, daytime and stress = first 14 days, each against that start's own 28 days before.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Start" }), _jsx("th", { class: "num", children: "Days in" }), _jsx("th", { class: "num", children: "Overnight" }), _jsx("th", { class: "num", children: "Daytime before" }), _jsx("th", { class: "num", children: "Daytime" }), _jsx("th", { class: "num opt", children: "Stress min" })] }) }), _jsx("tbody", { children: table.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: monthYear(r.start) }), _jsx("td", { class: "num", children: r.daysIn }), _jsx("td", { class: `num ${tone(r.overnightChange)}`, children: signed(r.overnightChange, 1) }), _jsx("td", { class: "num", children: fmt(r.daytimeBefore, 0) }), _jsx("td", { class: `num ${tone(r.daytimeChange)}`, children: signed(r.daytimeChange, 1) }), _jsx("td", { class: `num opt ${tone(r.stressChange)}`, children: signed(r.stressChange, 0) })] }, r.start))) })] }) }) })] })), _jsxs(Card, { title: "Heart rate by month", note: "Months with 10+ readings. Dotted lines mark keto starts.", children: [_jsx(SeriesChart, { label: "Monthly lowest overnight and daytime heart rate", series: [
                            { name: 'Overnight lowest', tone: 's1', kind: 'line', points: mNight.map((m) => ({ x: dayX(m.month), y: m.value })), gap: 62 },
                            { name: 'Daytime', tone: 's2', kind: 'line', points: mDay.map((m) => ({ x: dayX(m.month), y: m.value })), gap: 62 },
                        ], xLines: starts.map((d) => ({ x: dayX(d) })), xFormat: xMonth, xDates: true, yFormat: (n) => n.toFixed(0), unit: "bpm", height: 200 }), _jsx(Legend, { items: [{ name: 'Lowest overnight', tone: 's1' }, { name: 'Daytime', tone: 's2' }] })] })] }));
}
