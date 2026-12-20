import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, isoToSerial, serialToIso, weekStart } from '../data/dates';
import { DAILY_NORMAL, normalBand, where } from '../calc/normal';
import { dayDate } from './format';
const LABEL = {
    none: 'No data', future: '', worse: 'Worse than usual', 'usual-lo': 'Usual, lower', 'usual-hi': 'Usual, higher',
    better: 'Better than usual', hit: 'Hit the target', part: 'Half way or more', miss: 'Under half', early: 'Not enough history yet',
};
export function classify(values, dates, mode, today) {
    const out = new Map();
    let band = new Map();
    if (mode.kind === 'normal') {
        const hist = [...values.entries()].map(([d, y]) => ({ x: isoToSerial(d), y }));
        band = new Map(normalBand(hist, DAILY_NORMAL, dates.filter((d) => values.has(d)).map(isoToSerial)).map((b) => [b.x, b]));
    }
    for (const d of dates) {
        const v = values.get(d);
        if (d > today)
            out.set(d, 'future');
        else if (v == null)
            out.set(d, 'none');
        else if (mode.kind === 'target')
            out.set(d, v >= mode.target ? 'hit' : v >= mode.target / 2 ? 'part' : 'miss');
        else {
            const b = band.get(isoToSerial(d));
            if (!b)
                out.set(d, 'early');
            else {
                const w = where(v, b);
                out.set(d, w === 'usual' ? (v >= (b.lo + b.hi) / 2 ? 'usual-hi' : 'usual-lo') : w === mode.better ? 'better' : 'worse');
            }
        }
    }
    return out;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ROWS = ['M', '', 'W', '', 'F', '', 'S'];
export function Calendar({ values, mode, today, format = (n) => n.toFixed(0), unit = '', label }) {
    const box = useRef(null);
    const [W, setW] = useState(640);
    const [picked, setPicked] = useState(null);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const LEFT = 16;
    const TOP = 14;
    const gap = 2;
    const minCell = 11;
    const weeks = Math.max(8, Math.min(53, Math.floor((W - LEFT) / (minCell + gap))));
    const cell = Math.min(16, Math.floor((W - LEFT) / weeks) - gap);
    const first = addDays(weekStart(today), -7 * (weeks - 1));
    const dates = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
    const cls = classify(values, dates, mode, today);
    const H = TOP + 7 * (cell + gap) + 2;
    const months = [];
    for (let w = 0; w < weeks; w++) {
        const d = addDays(first, w * 7);
        const prev = addDays(d, -7);
        if (w === 0 ? Number(d.slice(8)) <= 7 : d.slice(5, 7) !== prev.slice(5, 7)) {
            const m = Number(d.slice(5, 7)) - 1;
            months.push({ x: LEFT + w * (cell + gap), text: m === 0 ? d.slice(0, 4) : MONTHS[m] });
        }
    }
    const shown = picked ?? [...dates].reverse().find((d) => values.has(d) && d <= today) ?? null;
    const v = shown ? values.get(shown) : undefined;
    const legend = mode.kind === 'target' ? ['hit', 'part', 'miss', 'none'] : ['better', 'usual-hi', 'usual-lo', 'worse', 'none'];
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart calendar", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label, children: [months.filter((m, i) => i === 0 || m.x - months[i - 1].x > 24).map((m) => _jsx("text", { x: m.x, y: 9, children: m.text }, m.x)), ROWS.map((r, i) => (r ? _jsx("text", { x: 0, y: TOP + i * (cell + gap) + cell - 2, children: r }, i) : null)), dates.map((d, i) => {
                        const c = cls.get(d);
                        if (c === 'future')
                            return null;
                        const col = Math.floor(i / 7);
                        const row = i % 7;
                        return (_jsx("rect", { class: `cal ${c}${d === shown ? ' picked' : ''}`, x: LEFT + col * (cell + gap), y: TOP + row * (cell + gap), width: cell, height: cell, rx: 2, onPointerDown: () => setPicked(d), onPointerEnter: () => setPicked(d), children: _jsx("title", { children: dayDate(d) }) }, d));
                    })] }), _jsx("div", { class: "chart-tip", children: shown && (_jsxs("span", { children: [_jsx("b", { children: dayDate(shown) }), " \u00B7 ", v != null ? `${format(v)}${unit ? ` ${unit}` : ''}` : 'no data', v != null && _jsxs("span", { class: "muted", children: [" \u00B7 ", LABEL[cls.get(shown)]] }), _jsx("a", { class: "open-day", href: `#/day/${shown}`, children: "Open this day \u203A" })] })) }), _jsx("div", { class: "legend", children: legend.map((c) => _jsxs("span", { children: [_jsx("i", { class: `cal-key ${c}` }), c === 'hit' && mode.kind === 'target' ? `${format(mode.target)}${unit ? ` ${unit}` : ''} or more` : LABEL[c]] }, c)) })] }));
}
/** Chart or Calendar for one card, remembered on this device per card. */
export function useCalendarView(id) {
    const key = `hd.view.${id}`;
    const [on, setOn] = useState(() => {
        try {
            return localStorage.getItem(key) === 'calendar';
        }
        catch {
            return false;
        }
    });
    const set = (v) => {
        setOn(v);
        try {
            localStorage.setItem(key, v ? 'calendar' : 'chart');
        }
        catch { /* fine: lasts for this visit */ }
    };
    return [on, set];
}
export function ViewSwitch({ calendar, set }) {
    return (_jsxs("div", { class: "seg", role: "group", "aria-label": "View", children: [_jsx("button", { "aria-pressed": calendar ? 'false' : 'true', onClick: () => set(false), children: "Chart" }), _jsx("button", { "aria-pressed": calendar ? 'true' : 'false', onClick: () => set(true), children: "Calendar" })] }));
}
export const serialMap = (pts) => new Map(pts.map((p) => [serialToIso(p.x), p.y]));
