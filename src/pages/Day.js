import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { isIsoDate, todayIso } from '../data/dates';
import { nowSerial } from '../data/fasts';
import { dayView, nearDays } from '../calc/dayView';
import { WhereChip } from '../ui/Tile';
import { dayDate } from '../ui/format';
import { MonthPicker } from '../ui/MonthPicker';
import { DayGlucose } from './DayGlucose';
import { DayWhy } from './DayWhy';
// One day, everything: #/day/<date>. Opened from "Open this day" under any
// chart, from Track's date, and from the arrows here. Reading only: changes
// still happen in Track.
const LANE_H = 30;
const LEFT = 92;
export function Timeline({ lanes, isToday }) {
    const [tip, setTip] = useState(null);
    // Draw at the real pixel width so text stays the same size on every screen.
    const box = useRef(null);
    const [W, setW] = useState(640);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const right = 10;
    const x = (h) => LEFT + (h / 24) * (W - LEFT - right);
    const H = lanes.length * LANE_H + 26;
    const nowH = isToday ? new Date().getHours() + new Date().getMinutes() / 60 : null;
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart day-strip", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "The day on a 24-hour strip", children: [[0, 6, 12, 18, 24].map((h) => (_jsxs("g", { children: [_jsx("line", { class: "grid xgrid", x1: x(h), x2: x(h), y1: 4, y2: H - 20 }), _jsx("text", { x: x(h), y: H - 6, "text-anchor": h === 0 ? 'start' : h === 24 ? 'end' : 'middle', children: `${String(h % 24).padStart(2, '0')}:00` })] }, h))), nowH != null && _jsx("line", { class: "now-line", x1: x(nowH), x2: x(nowH), y1: 4, y2: H - 20 }), lanes.map((l, i) => {
                        const y = 6 + i * LANE_H;
                        const mid = y + LANE_H / 2 - 3;
                        return (_jsxs("g", { children: [_jsx("text", { class: "lane-label", x: LEFT - 8, y: mid + 4, "text-anchor": "end", children: l.label }), _jsx("line", { class: "lane-line", x1: LEFT, x2: W - right, y1: mid, y2: mid }), l.bars.map((b, j) => (_jsx("rect", { class: `lane-bar ${l.key} ${b.kind}`, x: x(b.a), y: mid - (b.kind === 'fast' || b.kind === 'bed' ? 4 : 7), width: Math.max(3, x(b.b) - x(b.a)), height: b.kind === 'fast' || b.kind === 'bed' ? 8 : 14, rx: 3, onPointerDown: () => setTip(b.label), onPointerEnter: () => setTip(b.label), children: _jsx("title", { children: b.label }) }, j))), l.marks.map((m, j) => (_jsx("circle", { class: `lane-mark ${l.key} ${m.kind}`, cx: x(m.h), cy: mid, r: 5, onPointerDown: () => setTip(m.label), onPointerEnter: () => setTip(m.label), children: _jsx("title", { children: m.label }) }, j)))] }, l.key));
                    })] }), _jsx("div", { class: "chart-tip small", children: tip ?? 'Tap a bar or dot for the time.' })] }));
}
export function DayPage({ date: raw }) {
    const { model } = useApp();
    const today = todayIso();
    const date = raw && isIsoDate(raw) ? raw : today;
    const v = useMemo(() => (model ? dayView(model, date, nowSerial()) : null), [model, date]);
    const { prev, next } = nearDays(date);
    const untimed = v ? v.lanes.filter((l) => l.untimed.length) : [];
    const [picking, setPicking] = useState(false);
    const has = (d) => !!model && (model.byDate.has(d) || model.oura.byDate.has(d) || model.checkins.some((c) => c.date === d));
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [_jsxs("div", { class: "between", style: { flexWrap: 'wrap' }, children: [_jsxs("h1", { style: { margin: 0 }, children: [dayDate(date), date === today ? ' · today' : ''] }), _jsxs("div", { class: "seg", role: "group", "aria-label": "Day", children: [_jsx("button", { class: "seg-link", "aria-expanded": picking ? 'true' : 'false', onClick: () => setPicking(!picking), children: "Pick a day" }), _jsx("a", { class: "seg-link", href: `#/day/${prev}`, "aria-label": "Day before", children: "\u2039" }), date !== today && _jsx("a", { class: "seg-link", href: `#/day/${today}`, children: "Today" }), next <= today ? _jsx("a", { class: "seg-link", href: `#/day/${next}`, "aria-label": "Day after", children: "\u203A" }) : _jsx("span", { class: "seg-link off", "aria-hidden": "true", children: "\u203A" })] })] }), picking && (_jsx("div", { class: "card", children: _jsx(MonthPicker, { value: date, today: today, has: has, onPick: (d) => { setPicking(false); location.hash = `#/day/${d}`; } }, date) })), !model && _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." }), v && (_jsxs(_Fragment, { children: [(v.event || (v.checkin?.tags.length ?? 0) > 0) && (_jsxs("div", { class: "chips", children: [v.event && _jsx("span", { class: "status-pill warn", children: v.event }), v.checkin?.tags.map((t) => _jsx("span", { class: "status-pill", children: t }, t))] })), !v.hasData && _jsx("div", { class: "card muted", children: "Nothing recorded for this day." }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "The day" }), _jsx("a", { class: "small", href: `#/track/${date}`, children: "Change in Track \u203A" })] }), _jsx(Timeline, { lanes: v.lanes, isToday: date === today }), untimed.length > 0 && (_jsxs("div", { class: "small", style: { marginTop: '8px' }, children: [_jsx("span", { class: "muted", children: "No time saved: " }), untimed.map((l) => _jsxs("span", { children: [_jsx("b", { children: l.label }), " ", l.untimed.join(', '), ". "] }, l.key))] })), _jsx("div", { class: "small muted", style: { marginTop: '6px' }, children: "Dark blue asleep, light blue in bed. Dark orange the eating window, light orange fasting." })] }), _jsx(DayGlucose, { date: date, eats: (v.lanes.find((l) => l.key === 'eat')?.bars ?? []).filter((b) => b.kind === 'eat' && b.a > 0.05).map((b) => b.a) }), _jsx(DayWhy, { date: date, rows: v.groups.flatMap((g) => g.rows) }), _jsxs("div", { class: "day-groups", children: [v.groups.map((g) => (_jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsx("h2", { children: g.title }) }), _jsx("table", { class: "data day-nums", children: _jsx("tbody", { children: g.rows.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.label }), _jsxs("td", { class: "num", children: [_jsx("b", { children: r.text }), r.where && _jsx(WhereChip, { where: r.where, better: r.better, lo: r.usual?.lo, hi: r.usual?.hi, format: (n) => (Math.abs(n) < 20 ? n.toFixed(1) : n.toFixed(0)) })] })] }, r.label))) }) })] }, g.title))), v.checkin && (_jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsx("h2", { children: "Check-in" }) }), _jsx("table", { class: "data day-nums", children: _jsx("tbody", { children: v.checkin.answers.map((a) => _jsxs("tr", { children: [_jsx("td", { children: a.label }), _jsx("td", { class: "num", children: _jsx("b", { children: a.text }) })] }, a.label)) }) }), v.checkin.note && _jsx("div", { class: "small", style: { marginTop: '6px' }, children: v.checkin.note })] }))] }), _jsx("div", { class: "small muted", children: "Usual, low or high compares with the 60 days before this one, for sleep and heart signals only." })] }))] }));
}
