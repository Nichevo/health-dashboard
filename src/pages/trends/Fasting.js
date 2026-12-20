import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { fastEffect, fastHeadline, fastWeekly, fromEvening, clock, lastMealNights } from '../../calc/food';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed, tone } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { TimingCard } from './Timing';
import { Calendar, ViewSwitch, useCalendarView } from '../../ui/Calendar';
const shift = (a, b) => (a != null && b != null ? Math.round(a - b) : null);
const shiftText = (m) => (m == null ? '' : m === 0 ? 'about the same' : `${Math.abs(m)} min ${m < 0 ? 'earlier' : 'later'}`);
export function FastingTopic() {
    const { model } = useApp();
    const [cal, setCal] = useCalendarView('fasting');
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    if (!model.cols.fields.fastHours)
        return _jsx("div", { class: "card muted", children: "No \"Fast hours\" column found in the Tracking tab." });
    const s = model.settings;
    const goal = s.fastGoalHours;
    const today = todayIso();
    const h = fastHeadline(model.days, today, goal);
    const weeks = fastWeekly(model.days, goal);
    const recent = weeks.filter((w) => w.week >= addDays(today, -26 * 7) && w.fasts > 0);
    const effect = fastEffect(weeks);
    const nights = lastMealNights(model.days, model.oura.byDate, addDays(today, -180));
    const change = h.avg != null && h.prev != null ? h.avg - h.prev : null;
    const lm = shift(h.lastMeal, h.lastMealPrev);
    // Fast hours per day: the Fasts tab where it has them, else the Tracking column.
    const fastCal = new Map();
    for (const d of model.days) {
        const v = d.f.fastHours;
        if (typeof v === 'number' && d.date >= addDays(today, -371))
            fastCal.set(d.date, v);
    }
    for (const [d, v] of model.fastDaily)
        if (d >= addDays(today, -371))
            fastCal.set(d, v);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Average fast, last 7 days", value: fmt(h.avg, 1, 'h'), sub: `${signed(change, 1, 'h')} vs week before`, subClass: tone(change, false) }), _jsx(Tile, { label: `Fasts reaching ${goal} h`, value: `${h.hit} of ${h.count}`, sub: h.lastDate ? `last fast ended ${shortDate(h.lastDate)}` : 'No fasts yet' }), _jsx(Tile, { label: "Typical last meal", value: fromEvening(h.lastMeal), sub: shiftText(lm), subClass: lm == null || lm === 0 ? '' : lm < 0 ? 'good' : 'bad' }), _jsx(Tile, { label: "Typical break-fast", value: clock(h.breakFast), sub: shiftText(shift(h.breakFast, h.breakFastPrev)) })] }), _jsx(Card, { title: cal ? 'Fasting, day by day' : 'Average fast each week', right: _jsx(ViewSwitch, { calendar: cal, set: setCal }), note: cal ? `Hours fasted each day against your ${goal} h goal. Long fasts are split across the days they ran.` : `Last 26 weeks. Faded weeks have under 4 fasts. Dashed line is your ${goal} h goal (set in Settings). Each fast counts on the day it ended.`, children: cal ? _jsx(Calendar, { label: "Fasting calendar", values: fastCal, mode: { kind: 'target', target: goal }, today: today, unit: "h", format: (n) => n.toFixed(1) }) : _jsx(SeriesChart, { label: "Average fast per week", series: [{ name: 'Average fast', tone: 's1', kind: 'bars', points: recent.filter((w) => w.avg != null).map((w) => ({ x: dayX(w.week), y: w.avg, faded: w.fasts < 4 })) }], yLines: [{ y: goal }], xFormat: xDate, xDates: true, yFormat: (n) => n.toFixed(0), unit: "h", zero: true, height: 190 }) }), _jsx(TimingCard, {}), _jsxs("div", { class: "two-col", children: [_jsx(Card, { title: "Fast length and the next week", note: "Next week's change in average weight, by this week's average fast. Weeks with 4+ fasts and 4+ weigh-ins in both weeks.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week's average fast" }), _jsx("th", { class: "num", children: "Next week" }), _jsx("th", { class: "num", children: "Weeks" })] }) }), _jsx("tbody", { children: effect.map((e) => _jsxs("tr", { children: [_jsx("td", { children: e.label }), _jsx("td", { class: `num ${tone(e.change)}`, children: _jsx("b", { children: signed(e.change, 2, 'kg') }) }), _jsx("td", { class: "num", children: e.weeks })] }, e.label)) })] }) }) }), _jsx(Card, { title: "Last meal and that night", note: "Last 6 months. The night that followed the last meal, from Oura.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Last meal" }), _jsx("th", { class: "num", children: "Sleep" }), _jsx("th", { class: "num", children: "Awake" }), _jsx("th", { class: "num", children: "Low HR" }), _jsx("th", { class: "num", children: "Nights" })] }) }), _jsx("tbody", { children: nights.map((n) => _jsxs("tr", { children: [_jsx("td", { children: n.label }), _jsx("td", { class: "num", children: fmt(n.sleep, 0) }), _jsx("td", { class: "num", children: fmt(n.awake, 0) }), _jsx("td", { class: "num", children: fmt(n.lowestHr, 0) }), _jsx("td", { class: "num", children: n.nights })] }, n.label)) })] }) }) })] }), _jsx(Card, { title: "Week by week", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week of" }), _jsx("th", { class: "num", children: "Average" }), _jsx("th", { class: "num", children: "Fasts" }), _jsxs("th", { class: "num", children: [goal, " h+"] }), _jsx("th", { class: "num", children: "Avg kg" })] }) }), _jsx("tbody", { children: [...recent].reverse().slice(0, 12).map((w) => _jsxs("tr", { children: [_jsx("td", { children: shortDate(w.week) }), _jsx("td", { class: "num", children: fmt(w.avg, 1) }), _jsx("td", { class: "num", children: w.fasts }), _jsx("td", { class: "num", children: w.hit }), _jsx("td", { class: "num", children: fmt(w.kg, 1) })] }, w.week)) })] }) }) })] }));
}
