import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { addDays } from '../../data/dates';
import { isoToSerial, serialToIso } from '../../data/dates';
import { fmt, monthYear, shortDate, signed, tone } from '../../ui/format';
export const dayX = (d) => isoToSerial(d);
export const xDate = (x) => shortDate(serialToIso(x));
export const xMonth = (x) => monthYear(serialToIso(x));
export const CHART_RANGES = [
    { id: '1M', days: 30 },
    { id: '3M', days: 91 },
    { id: '6M', days: 182 },
    { id: '1Y', days: 365 },
    { id: 'All', days: 0 },
];
/** A chart time range: the chosen id, its first date ('' for All), and whether it is short enough to show single days. */
export function useChartRange(initial = '6M') {
    const [id, setId] = useState(initial);
    const r = CHART_RANGES.find((x) => x.id === id) ?? CHART_RANGES[2];
    const from = (today) => (r.days ? addDays(today, -r.days) : '');
    return { id, setId, from, daily: r.days > 0 && r.days <= 31 };
}
export function RangePicker({ id, setId }) {
    return (_jsx("div", { class: "seg", role: "group", "aria-label": "Range", children: CHART_RANGES.map((r) => _jsx("button", { "aria-pressed": id === r.id ? 'true' : 'false', onClick: () => setId(r.id), children: r.id }, r.id)) }));
}
export function Card({ title, children, note, right }) {
    return (_jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: title }), right] }), children, note && _jsx("div", { class: "small muted", style: { marginTop: '8px' }, children: note })] }));
}
/** "Now / vs 7 before / vs baseline" table; green is better whichever way that is. */
export function CompareTable({ title, rows, hasBaseline }) {
    // Rounded first, so a change that shows as ±0 isn't coloured.
    const diff = (a, b, dp = 0) => (a != null && b != null ? Math.round((a - b) * 10 ** dp) / 10 ** dp : null);
    return (_jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: title }), _jsx("th", { class: "num", children: "Now" }), _jsx("th", { class: "num", children: "vs prev 7" }), hasBaseline && _jsx("th", { class: "num", children: "vs base" })] }) }), _jsx("tbody", { children: rows.map((r) => {
                        const p = diff(r.c.now, r.c.prev, r.dp);
                        const b = diff(r.c.now, r.c.base, r.dp);
                        return (_jsxs("tr", { children: [_jsx("td", { children: r.label }), _jsx("td", { class: "num", children: _jsx("b", { children: fmt(r.c.now, r.dp, r.unit) }) }), _jsx("td", { class: `num ${tone(p, !r.higherIsBetter)}`, children: signed(p, r.dp) }), hasBaseline && _jsx("td", { class: `num ${tone(b, !r.higherIsBetter)}`, children: signed(b, r.dp) })] }, r.label));
                    }) })] }) }));
}
export function Meter({ label, source, value, target, unit, done }) {
    const pct = value == null || target <= 0 ? 0 : Math.min(100, (value / target) * 100);
    const hit = done ?? (value != null && value >= target);
    return (_jsxs("div", { class: "meter", children: [_jsxs("div", { class: "between small", children: [_jsxs("span", { children: [label, " ", _jsxs("span", { class: "muted", children: ["\u00B7 ", source] })] }), _jsxs("b", { class: hit ? 'good' : '', children: [fmt(value, 0), " / ", fmt(target, unit === 'min' && target % 1 ? 1 : 0), " ", unit, hit ? ' ✓' : ''] })] }), _jsx("div", { class: "track", children: _jsx("div", { class: `fill${hit ? ' done' : ''}`, style: { width: `${pct}%` } }) })] }));
}
export const NoOura = () => (_jsxs("div", { class: "card muted", children: ["No Oura data found. The app reads the \"Oura Daily\" and \"Oura Workouts\" tabs; if yours are named differently, add ", _jsx("code", { children: "tab.oura_daily" }), " or ", _jsx("code", { children: "tab.oura_workouts" }), " rows to the Settings tab."] }));
/** The one wording used under every chart with a "your normal" band. */
export function normalNote(per) {
    return per === 'week'
        ? 'Shaded: your usual range, the middle 80% of the 26 weeks before each week.'
        : `Shaded: your usual range, the middle 80% of the 60 days before each ${per}. Ringed ${per === 'night' ? 'nights' : per === 'morning' ? 'mornings' : 'days'} were outside it.`;
}
