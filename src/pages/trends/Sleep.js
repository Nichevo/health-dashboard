import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { slowShifts } from '../../calc/shifts';
import { modelPins } from '../../calc/pins';
import { addDays, todayIso } from '../../data/dates';
import { SLEEP_ROWS, compare, dozeSummary, fromEveningMinutes, sleepByWeekday, sleepWeekly } from '../../calc/oura';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile, WhereChip } from '../../ui/Tile';
import { DAILY_NORMAL, WEEKLY_NORMAL, latestWhere, normalBand } from '../../calc/normal';
import { fmt, shortDate } from '../../ui/format';
import { Card, CompareTable, NoOura, RangePicker, dayX, normalNote, useChartRange, xDate } from './common';
import { eventBands } from '../../ui/bands';
import { CutoffSleepCard } from './CutoffSleep';
import { TimingCard } from './Timing';
import { SleepDebtCard } from './SleepDebt';
import { Calendar, ViewSwitch, serialMap, useCalendarView } from '../../ui/Calendar';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function SleepTopic() {
    const { model } = useApp();
    const range = useChartRange('6M');
    const [cal, setCal] = useCalendarView('sleep-score');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const days = model.oura.days;
    if (!days.length)
        return _jsx(NoOura, {});
    const s = model.settings;
    const today = todayIso();
    const end = days[days.length - 1].date < today ? days[days.length - 1].date : today;
    const baseline = { start: s.baselineStart, end: s.baselineEnd };
    const hasBase = !!(s.baselineStart && s.baselineEnd);
    const rows = SLEEP_ROWS.map((r) => ({ label: r.label, c: compare(days, r.get, end, baseline), dp: r.dp, unit: r.unit, higherIsBetter: r.higherIsBetter }));
    const doze = dozeSummary(days, end);
    const weeks = sleepWeekly(days.filter((d) => d.date >= addDays(today, -26 * 7))).filter((w) => w.nights >= 4);
    const last = days[days.length - 1];
    const from = range.from(today);
    const chartPoints = range.daily
        ? days.filter((d) => d.date >= from && d.sleepScore != null).map((d) => ({ x: dayX(d.date), y: d.sleepScore }))
        : sleepWeekly(days.filter((d) => d.date >= from)).filter((w) => w.nights >= 4 && w.score != null).map((w) => ({ x: dayX(w.week), y: w.score }));
    // Your normal: from all history, so the band starts at the left edge of short ranges too.
    const allNightly = days.filter((d) => d.sleepScore != null).map((d) => ({ x: dayX(d.date), y: d.sleepScore }));
    const scoreHistory = range.daily ? allNightly : sleepWeekly(days).filter((w) => w.nights >= 4 && w.score != null).map((w) => ({ x: dayX(w.week), y: w.score }));
    const scoreBand = normalBand(scoreHistory, range.daily ? DAILY_NORMAL : WEEKLY_NORMAL, chartPoints.map((p) => p.x));
    const lastWhere = last.sleepScore != null ? latestWhere(allNightly.filter((p) => p.x <= dayX(last.date))) : null;
    const byDay = sleepByWeekday(days, addDays(today, -26 * 7));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Last night", value: fmt(last.sleepScore, 0), chip: lastWhere && _jsx(WhereChip, { ...lastWhere, better: "high" }), sub: `${shortDate(last.date)} · ${fmt(last.sleepMin != null ? last.sleepMin / 60 : null, 1, 'h')} asleep` }), _jsx(Tile, { label: "Evening dozes", value: `${doze.withDoze} of ${doze.nights}`, sub: doze.avgMin != null ? `nights · ${fmt(doze.avgMin, 0)} min on average` : 'nights in the last 7' }), _jsx(Tile, { label: "Bedtime, last night", value: last.bedtime ?? '–', sub: `Up at ${last.wake ?? '–'}` }), _jsx(Tile, { label: "Readiness", value: fmt(last.readiness, 0), sub: "This morning" })] }), _jsx(Card, { title: "Last 7 nights", note: hasBase ? `Baseline: ${shortDate(s.baselineStart)} – ${shortDate(s.baselineEnd)}. Green is better, whichever way that is.` : 'Set a comparison baseline in Settings to add a third column.', children: _jsx(CompareTable, { title: "", rows: rows, hasBaseline: hasBase }) }), _jsx(SleepDebtCard, { days: days, today: today }), _jsxs("div", { class: "two-col", children: [_jsx(Card, { title: cal ? 'Sleep score, day by day' : range.daily ? 'Nightly sleep score' : 'Weekly sleep score', right: _jsxs("div", { class: "card-controls", children: [_jsx(ViewSwitch, { calendar: cal, set: setCal }), !cal && _jsx(RangePicker, { id: range.id, setId: range.setId })] }), note: cal ? 'Each night against the 60 nights before it. Tap a square to read it.' : `${range.daily ? 'Each night.' : 'Weekly average, weeks with 4+ nights.'} Dashed line at 80. ${normalNote(range.daily ? 'night' : 'week')}`, children: cal ? _jsx(Calendar, { label: "Sleep score calendar", values: serialMap(allNightly), mode: { kind: 'normal', better: 'high' }, today: today }) : _jsx(SeriesChart, { label: range.daily ? 'Nightly sleep score' : 'Weekly average sleep score', series: [{ name: 'Score', tone: 's1', kind: 'line', points: chartPoints, gap: range.daily ? 2 : 14, withDots: range.daily }], yLines: [{ y: 80 }], xLines: slowShifts(days, today).filter((x) => x.id === 'sleepScore' && x.from >= from).map((x) => ({ x: dayX(x.from), label: `${x.up ? 'up' : 'down'} from here` })), normal: { of: 'Score', band: scoreBand, better: 'high' }, dayLink: range.daily, pins: range.daily ? modelPins(model) : undefined, bands: eventBands(model.lifeEvents), xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0) }) }), _jsx(Card, { title: "Sleep by night of the week", note: "Last 26 weeks, by the night sleep started. The two shortest are dark.", children: _jsx(SeriesChart, { label: "Average hours of sleep by night of the week", series: [
                                { name: 'Hours', tone: 's3', kind: 'bars', points: byDay.filter((d) => d.hours != null && !d.short).map((d) => ({ x: d.day, y: d.hours })) },
                                { name: 'Shortest', tone: 's1', kind: 'bars', points: byDay.filter((d) => d.hours != null && d.short).map((d) => ({ x: d.day, y: d.hours })) },
                            ], xFormat: (x) => DAYS[x] ?? '', yFormat: (n) => n.toFixed(1), unit: "h", height: 170 }) })] }), _jsx(TimingCard, {}), _jsx(CutoffSleepCard, {}), _jsx(Card, { title: "Week by week", note: "Bed and wake are the week's middle (median) times.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week of" }), _jsx("th", { class: "num", children: "Score" }), _jsx("th", { class: "num", children: "Hours" }), _jsx("th", { class: "num opt", children: "Awake" }), _jsx("th", { class: "num", children: "HRV" }), _jsx("th", { class: "num", children: "Bed" }), _jsx("th", { class: "num", children: "Wake" }), _jsx("th", { class: "num opt", children: "Dozes" }), _jsx("th", { class: "num opt", children: "Nights" })] }) }), _jsx("tbody", { children: [...weeks].reverse().slice(0, 12).map((w) => (_jsxs("tr", { children: [_jsx("td", { children: shortDate(w.week) }), _jsx("td", { class: "num", children: fmt(w.score, 0) }), _jsx("td", { class: "num", children: fmt(w.hours, 1) }), _jsx("td", { class: "num opt", children: fmt(w.awake, 0) }), _jsx("td", { class: "num", children: fmt(w.hrv, 0) }), _jsx("td", { class: "num", children: fromEveningMinutes(w.bedtime) }), _jsx("td", { class: "num", children: fromEveningMinutes(w.wake) }), _jsx("td", { class: "num opt", children: w.dozeNights }), _jsx("td", { class: "num opt", children: w.nights })] }, w.week))) })] }) }) })] }));
}
