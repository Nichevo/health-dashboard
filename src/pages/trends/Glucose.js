import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { mean } from '../../calc/stats';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Card } from './common';
import { useEntries } from './foodCommon';
import { mealResponses } from '../../calc/mealGlucose';
import { GlucoseCurves } from './GlucoseCurves';
// CGM days from the Ottai Glucose tab. Full days only for averages.
const nums = (xs) => xs.filter((v) => v != null);
function sensorSummary(days) {
    const full = days.filter((d) => d.full);
    return {
        from: days[0]?.date,
        to: days[days.length - 1]?.date,
        full: full.length,
        avg: mean(nums(full.map((d) => d.avg))),
        high: full.length ? Math.max(...nums(full.map((d) => d.high))) : null,
        inRange: mean(nums(full.map((d) => d.inRange))),
        carbs: mean(nums(full.map((d) => d.carbs))),
    };
}
export function GlucoseTopic() {
    const { model } = useApp();
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const g = model.glucose;
    if (!g.length) {
        return (_jsx(Card, { title: "No glucose data yet", children: _jsxs("p", { class: "small", style: { margin: 0 }, children: ["Add a tab called ", _jsx("b", { children: model.settings.tabs.glucose }), " with one row per day: Date, Sensor, Day type (Warm-up, Full or Partial), Average, Highest and Lowest (mmol/L), time in range, and optionally each meal's pre-meal and peak readings."] }) }));
    }
    const sensors = [...new Set(g.map((d) => d.sensor))];
    const sums = sensors.map((s) => ({ s, x: sensorSummary(g.filter((d) => d.sensor === s)) }));
    const latest = sums[sums.length - 1];
    const first = sums.length > 1 ? sums[0] : null;
    const full = g.filter((d) => d.full);
    const meals = g.filter((d) => Object.keys(d.meals).length > 0);
    // Sensors can be months apart, so days are placed side by side with a gap between sensors.
    const xOf = new Map();
    full.forEach((d, i) => xOf.set(d.date, i + 2 * sensors.indexOf(d.sensor)));
    const dateAt = new Map([...xOf.entries()].map(([d, x]) => [x, d]));
    const pts = (k) => full.filter((d) => d[k] != null).map((d) => ({ x: xOf.get(d.date), y: d[k] }));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: `Average, sensor ${latest.s}`, value: fmt(latest.x.avg, 1, 'mmol/L'), sub: first ? `${signed(latest.x.avg != null && first.x.avg != null ? latest.x.avg - first.x.avg : null, 1)} on sensor ${first.s}` : `${latest.x.full} full days`, subClass: first && latest.x.avg != null && first.x.avg != null && latest.x.avg < first.x.avg ? 'good' : '' }), _jsx(Tile, { label: "In range 3.9\u20137.8", value: fmt(latest.x.inRange, 0, '%'), sub: first ? `sensor ${first.s}: ${fmt(first.x.inRange, 0, '%')}` : 'of the day, full days' }), _jsx(Tile, { label: "Highest on a full day", value: fmt(latest.x.high, 1), sub: first ? `sensor ${first.s}: ${fmt(first.x.high, 1)}` : 'mmol/L' }), _jsx(Tile, { label: "Carbs on full days", value: fmt(latest.x.carbs, 0, 'g'), sub: first ? `sensor ${first.s}: ${fmt(first.x.carbs, 0, 'g')}` : 'a day' })] }), _jsx(GlucoseCurves, {}), _jsx(Card, { title: "Each sensor", note: "Days = full days. Full days only: warm-up and part days skew the figures. Carbs are from your Tracking tab.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "#" }), _jsx("th", { children: "Dates" }), _jsx("th", { class: "num", children: "Days" }), _jsx("th", { class: "num", children: "Avg" }), _jsx("th", { class: "num", children: "In range" }), _jsx("th", { class: "num", children: "Carbs" })] }) }), _jsx("tbody", { children: sums.map(({ s, x }) => (_jsxs("tr", { children: [_jsx("td", { children: s }), _jsxs("td", { children: [shortDate(x.from), "\u2013", shortDate(x.to)] }), _jsx("td", { class: "num", children: x.full }), _jsx("td", { class: "num", children: _jsx("b", { children: fmt(x.avg, 1) }) }), _jsx("td", { class: "num", children: fmt(x.inRange, 0, '%') }), _jsx("td", { class: "num", children: fmt(x.carbs, 0, 'g') })] }, s))) })] }) }) }), _jsxs(Card, { title: "Each full day", note: "Full days side by side, with a break between sensors. Dashed line at 7.8, the top of the target range.", children: [_jsx(SeriesChart, { label: "Daily average, highest and lowest glucose", series: [
                            { name: 'Highest', tone: 's2', kind: 'line', withDots: true, points: pts('high'), gap: 1 },
                            { name: 'Average', tone: 's1', kind: 'line', withDots: true, points: pts('avg'), gap: 1 },
                            { name: 'Lowest', tone: 's3', kind: 'line', withDots: true, points: pts('low'), gap: 1 },
                        ], yLines: [{ y: 7.8, label: '7.8' }], xFormat: (x) => shortDate(dateAt.get(x) ?? null), yFormat: (n) => n.toFixed(1), unit: "mmol/L", height: 200 }), _jsx(Legend, { items: [{ name: 'Highest', tone: 's2' }, { name: 'Average', tone: 's1' }, { name: 'Lowest', tone: 's3' }] })] }), meals.length > 0 && _jsx(MealResponses, { days: meals }), g.some((d) => d.note) && (_jsx(Card, { title: "Notes", children: _jsx("ul", { class: "plain", children: g.filter((d) => d.note).map((d) => _jsxs("li", { class: "small", children: [_jsx("b", { children: shortDate(d.date) }), " ", _jsxs("span", { class: "muted", children: ["(", d.dayType || 'day', ")"] }), " ", d.note] }, d.date)) }) }))] }));
}
/**
 * Each Ottai meal marker matched to what FatSecret says you ate in that meal,
 * smallest rise first. Kept small on purpose: CGM sensors are occasional.
 */
function MealResponses({ days }) {
    const { entries, loading } = useEntries(days[0].date);
    const list = mealResponses(days, entries);
    return (_jsxs(Card, { title: "Meals, smallest rise first", note: "Rise = peak minus the pre-meal reading, mmol/L, from the meal markers in the Ottai app. Food is what FatSecret has for that meal on that day. A rise under 2 is a gentle meal.", children: [loading && !entries && _jsx("p", { class: "small muted", style: { margin: 0 }, children: "Loading your food entries\u2026" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Meal" }), _jsx("th", { children: "What you ate" }), _jsx("th", { class: "num", children: "Net carbs" }), _jsx("th", { class: "num", children: "Rise" })] }) }), _jsx("tbody", { children: list.map((r) => (_jsxs("tr", { children: [_jsxs("td", { children: [shortDate(r.date), _jsx("div", { class: "small muted", children: r.meal })] }), _jsx("td", { class: "small", children: r.foods.length ? r.foods.join(', ') : _jsx("span", { class: "muted", children: "not in FatSecret" }) }), _jsx("td", { class: "num", children: fmt(r.carbs, 0, 'g') }), _jsx("td", { class: `num ${r.rise != null && r.rise >= 2 ? 'bad' : ''}`, children: _jsx("b", { children: r.rise != null ? signed(r.rise, 1) : `peak ${fmt(r.peak, 1)}` }) })] }, `${r.date}${r.meal}`))) })] }) })] }));
}
