import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { addDays, weekStart } from '../data/dates';
// A small month grid for jumping straight to a day. Days with something
// recorded are marked; future days can't be picked.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthOf = (d) => d.slice(0, 7);
export function shiftMonth(ym, by) {
    const [y, m] = ym.split('-').map(Number);
    const t = y * 12 + (m - 1) + by;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
/** Monday-first weeks covering the month, as dates (outside days included). */
export function monthGrid(ym) {
    const first = `${ym}-01`;
    const start = weekStart(first);
    const out = [];
    for (let d = start;; d = addDays(d, 1)) {
        if (out.length % 7 === 0 && out.length && monthOf(d) !== ym)
            break;
        out.push(d);
    }
    return out;
}
export function MonthPicker({ value, today, has, onPick }) {
    const [ym, setYm] = useState(monthOf(value));
    const [y, m] = ym.split('-').map(Number);
    const canNext = ym < monthOf(today);
    return (_jsxs("div", { class: "month-picker", children: [_jsxs("div", { class: "between", children: [_jsx("button", { class: "btn quiet", onClick: () => setYm(shiftMonth(ym, -12)), "aria-label": "Year before", children: "\u00AB" }), _jsx("button", { class: "btn quiet", onClick: () => setYm(shiftMonth(ym, -1)), "aria-label": "Month before", children: "\u2039" }), _jsxs("b", { children: [MONTHS[m - 1], " ", y] }), _jsx("button", { class: "btn quiet", disabled: !canNext, onClick: () => setYm(shiftMonth(ym, 1)), "aria-label": "Month after", children: "\u203A" }), _jsx("button", { class: "btn quiet", disabled: !canNext, onClick: () => setYm(shiftMonth(ym, 12) > monthOf(today) ? monthOf(today) : shiftMonth(ym, 12)), "aria-label": "Year after", children: "\u00BB" })] }), _jsxs("div", { class: "mp-grid", children: [['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => _jsx("span", { class: "mp-head", children: d }, `h${i}`)), monthGrid(ym).map((d) => {
                        const out = monthOf(d) !== ym;
                        const future = d > today;
                        const cls = `mp-day${out ? ' out' : ''}${has(d) ? ' has' : ''}${d === value ? ' on' : ''}${d === today ? ' today' : ''}`;
                        return (_jsx("button", { class: cls, disabled: future, onClick: () => onPick(d), "aria-label": d, "aria-pressed": d === value ? 'true' : 'false', children: Number(d.slice(8)) }, d));
                    })] }), _jsx("div", { class: "small muted", children: "Marked days have something recorded." })] }));
}
