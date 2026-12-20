import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, isoToSerial, todayIso } from '../data/dates';
import { MEASURES, pairs, relation, strengthWord } from '../calc/explore';
import { SeriesChart } from '../ui/SeriesChart';
import { xDate } from './trends/common';
import { shortDate } from '../ui/format';
// Explore: pick any two measures and see them together, over time and as a
// scatter, with the second one on the same day or 1 to 2 days later.
// Choices are remembered on this device.
const RANGES = [{ id: '3M', days: 91 }, { id: '6M', days: 182 }, { id: '1Y', days: 365 }, { id: 'All', days: 0 }];
const LAGS = [{ v: 0, label: 'Same day' }, { v: 1, label: 'Next day' }, { v: 2, label: '2 days later' }];
const KEY = 'hd.explore';
function load() {
    const d = { a: 'oura.steps', b: 'oura.sleepScore', lag: 1, range: '6M' };
    try {
        return { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    }
    catch {
        return d;
    }
}
function Scatter({ ps, aLabel, bLabel, line }) {
    const box = useRef(null);
    const [W, setW] = useState(600);
    const [pick, setPick] = useState(null);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const H = Math.min(320, Math.max(220, W * 0.6)), L = 44, R = 10, T = 10, B = 30;
    const ax = ps.map((p) => p.a), by = ps.map((p) => p.b);
    const [x0, x1] = [Math.min(...ax), Math.max(...ax)];
    const [y0, y1] = [Math.min(...by), Math.max(...by)];
    const px = (v) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
    const py = (v) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
    const f = (v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-NZ') : String(Math.round(v * 10) / 10));
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart scatter", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${bLabel} against ${aLabel}`, children: [[y0, (y0 + y1) / 2, y1].map((v) => _jsxs("g", { children: [_jsx("line", { class: "grid", x1: L, x2: W - R, y1: py(v), y2: py(v) }), _jsx("text", { x: L - 4, y: py(v) + 4, "text-anchor": "end", children: f(v) })] }, `y${v}`)), [x0, (x0 + x1) / 2, x1].map((v, i) => _jsx("text", { x: px(v), y: H - 14, "text-anchor": i === 0 ? 'start' : i === 2 ? 'end' : 'middle', children: f(v) }, `x${v}`)), _jsx("text", { x: (L + W - R) / 2, y: H - 1, "text-anchor": "middle", class: "lane-label", children: aLabel }), line && _jsx("line", { class: "fit", x1: px(x0), x2: px(x1), y1: py(line.intercept + line.slope * x0), y2: py(line.intercept + line.slope * x1) }), ps.map((p) => _jsx("circle", { class: `sc-dot${pick?.date === p.date ? ' picked' : ''}`, cx: px(p.a), cy: py(p.b), r: 3.2, onPointerEnter: () => setPick(p), onPointerDown: () => setPick(p) }, p.date))] }), _jsx("div", { class: "chart-tip", children: pick ? _jsxs("span", { children: [_jsx("b", { children: shortDate(pick.date) }), " \u00B7 ", aLabel, " ", f(pick.a), " \u00B7 ", bLabel, " ", f(pick.b), _jsx("a", { class: "open-day", href: `#/day/${pick.date}`, children: "Open this day \u203A" })] }) : _jsx("span", { class: "muted", children: "Each dot is one day. Tap a dot to see which." }) })] }));
}
export function ExplorePage() {
    const { model } = useApp();
    const [st, setSt] = useState(load);
    const set = (p) => {
        const next = { ...st, ...p };
        setSt(next);
        try {
            localStorage.setItem(KEY, JSON.stringify(next));
        }
        catch { /* fine */ }
    };
    if (!model)
        return _jsx("div", { class: "page", children: _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." }) });
    const today = todayIso();
    const days = RANGES.find((r) => r.id === st.range)?.days ?? 182;
    const from = days ? addDays(today, -days) : model.days[0]?.date ?? today;
    const A = MEASURES.find((m) => m.key === st.a) ?? MEASURES[0];
    const Bm = MEASURES.find((m) => m.key === st.b) ?? MEASURES[1];
    const ps = pairs(model.byDate, A.key, Bm.key, st.lag, from, addDays(today, -st.lag));
    const rel = relation(ps);
    const lagText = st.lag === 0 ? 'the same day' : st.lag === 1 ? 'the next day' : '2 days later';
    const series = (key) => {
        const out = [];
        for (let d = from; d <= today; d = addDays(d, 1)) {
            const v = model.byDate.get(d)?.f[key];
            if (typeof v === 'number')
                out.push({ x: isoToSerial(d), y: v });
        }
        return out;
    };
    const sentence = () => {
        if (!rel)
            return `Only ${ps.length} days have both in this range. It needs at least 10.`;
        const dir = rel.r > 0 ? 'higher' : 'lower';
        const sure = rel.p < 0.01 ? 'unlikely to be luck' : rel.p < 0.1 ? 'could still be luck' : 'easily luck';
        if (Math.abs(rel.r) < 0.1)
            return `Over ${rel.n} days there's no real link between ${A.label.toLowerCase()} and ${Bm.label.toLowerCase()} ${lagText}.`;
        return `Over ${rel.n} days, more ${A.label.toLowerCase()} went with ${dir} ${Bm.label.toLowerCase()} ${lagText}: ${strengthWord(rel.r)} (r ${rel.r.toFixed(2)}), ${sure}.`;
    };
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [_jsx("h1", { children: "Explore" }), _jsxs("div", { class: "card stack", style: { gap: '10px' }, children: [_jsxs("div", { class: "explore-pick", children: [_jsxs("label", { children: ["First", _jsx("select", { value: A.key, onChange: (e) => set({ a: e.currentTarget.value }), children: MEASURES.map((m) => _jsx("option", { value: m.key, children: m.label }, m.key)) })] }), _jsxs("label", { children: ["Then", _jsx("select", { value: Bm.key, onChange: (e) => set({ b: e.currentTarget.value }), children: MEASURES.map((m) => _jsx("option", { value: m.key, children: m.label }, m.key)) })] })] }), _jsxs("div", { class: "between", style: { flexWrap: 'wrap', gap: '8px' }, children: [_jsx("div", { class: "seg", role: "group", "aria-label": "When", children: LAGS.map((l) => _jsx("button", { "aria-pressed": st.lag === l.v ? 'true' : 'false', onClick: () => set({ lag: l.v }), children: l.label }, l.v)) }), _jsx("div", { class: "seg", role: "group", "aria-label": "How far back", children: RANGES.map((r) => _jsx("button", { "aria-pressed": st.range === r.id ? 'true' : 'false', onClick: () => set({ range: r.id }), children: r.id }, r.id)) })] }), _jsx("div", { class: "banner", children: sentence() })] }), ps.length >= 10 && (_jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsxs("h2", { children: [Bm.label, " ", lagText, " against ", A.label.toLowerCase()] }) }), _jsx(Scatter, { ps: ps, aLabel: A.label, bLabel: Bm.label, line: rel && Math.abs(rel.r) >= 0.1 ? rel : null })] })), _jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsx("h2", { children: "Over time" }) }), _jsx(SeriesChart, { label: A.label, series: [{ name: A.label, tone: 's1', kind: 'line', withDots: true, points: series(A.key), gap: 3 }], xFormat: xDate, xDates: true, height: 130, dayLink: true }), _jsx(SeriesChart, { label: Bm.label, series: [{ name: Bm.label, tone: 's2', kind: 'line', withDots: true, points: series(Bm.key), gap: 3 }], xFormat: xDate, xDates: true, height: 130, dayLink: true })] }), _jsx("div", { class: "small muted", children: "A link here isn't proof one causes the other; both can follow something else, like a busy week. To test a hunch properly, use Findings, which adjust for your trend and for luck." })] }));
}
