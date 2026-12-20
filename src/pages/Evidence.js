import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dayDots, lagGaps, lagOf, median } from '../calc/evidence';
import { pct, sizeText } from '../calc/effect';
import { dayDate, fmt } from '../ui/format';
// "Show the days" on a finding: the plain values behind it, so you can see
// the spread, spot odd days and open any of them. Folded by default.
const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
function useWidth(min = 260) {
    const box = useRef(null);
    const [W, setW] = useState(600);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(min, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return [box, W];
}
/** A fixed small wobble per date so dots on the same value don't hide each other. */
const wobble = (d) => {
    let h = 0;
    for (const c of d)
        h = (h * 31 + c.charCodeAt(0)) % 997;
    return h / 997 - 0.5;
};
function DotStrip({ dots, f }) {
    const [box, W] = useWidth();
    const [pick, setPick] = useState(null);
    const vals = dots.map((d) => d.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi - lo < 1e-9) {
        lo -= 1;
        hi += 1;
    }
    const L = 92, R = 12, rowH = 40, T = 6;
    const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    const rows = [
        { on: true, label: 'With it', dots: dots.filter((d) => d.on) },
        { on: false, label: 'Without', dots: dots.filter((d) => !d.on) },
    ];
    const H = T + rows.length * rowH + 20;
    const dp = Math.abs(hi) >= 20 ? 0 : 1;
    const ticks = [lo, (lo + hi) / 2, hi];
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart evidence", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Each day's ${lc(f.outcomeLabel)}, with and without the habit`, children: [ticks.map((t) => _jsxs("g", { children: [_jsx("line", { class: "grid xgrid", x1: x(t), x2: x(t), y1: T, y2: H - 18 }), _jsx("text", { x: x(t), y: H - 4, "text-anchor": t === lo ? 'start' : t === hi ? 'end' : 'middle', children: fmt(t, dp) })] }, t)), rows.map((r, i) => {
                        const mid = T + i * rowH + rowH / 2;
                        const m = median(r.dots.map((d) => d.v));
                        return (_jsxs("g", { children: [_jsxs("text", { class: "lane-label", x: L - 8, y: mid + 4, "text-anchor": "end", children: [r.label, " (", r.dots.length, ")"] }), r.dots.map((d) => (_jsx("circle", { class: `edot ${r.on ? 'on' : 'off'}${pick?.date === d.date ? ' picked' : ''}`, cx: x(d.v), cy: mid + wobble(d.date) * (rowH - 12), r: 3.2, onPointerDown: () => setPick(d), onPointerEnter: () => setPick(d) }, d.date))), m != null && _jsx("line", { class: "emedian", x1: x(m), x2: x(m), y1: mid - rowH / 2 + 3, y2: mid + rowH / 2 - 3 })] }, r.label));
                    })] }), _jsx("div", { class: "chart-tip", children: pick
                    ? _jsxs("span", { children: [_jsx("b", { children: dayDate(pick.date) }), " \u00B7 ", fmt(pick.v, dp), f.unit ? ` ${f.unit}` : '', " \u00B7 ", pick.on ? 'with it' : 'without', _jsx("a", { class: "open-day", href: `#/day/${pick.date}`, children: "Open this day \u203A" })] })
                    : _jsx("span", { class: "muted", children: "Tap a dot to see the day. The dark line in each row is the middle day." }) })] }));
}
function LagBars({ f, p }) {
    const gaps = useMemo(() => lagGaps(p, f), [p, f]);
    const [box, W] = useWidth();
    const shown = gaps.filter((g) => g.gap != null);
    if (shown.length < 2)
        return null;
    const max = Math.max(...shown.map((g) => Math.abs(g.gap)), 1e-9);
    const H = 120, T = 16, B = 30, mid = T + (H - T - B) / 2, hh = (H - T - B) / 2;
    const bw = W / gaps.length;
    const found = lagOf(f);
    return (_jsx("div", { ref: box, children: _jsxs("svg", { class: "chart evidence", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "The effect when the habit was 0 to 3 days before", children: [_jsx("line", { class: "grid", x1: 0, x2: W, y1: mid, y2: mid }), gaps.map((g, i) => {
                    if (g.gap == null)
                        return _jsx("text", { x: i * bw + bw / 2, y: mid + 4, "text-anchor": "middle", children: "\u2013" }, g.lag);
                    const h = (Math.abs(g.gap) / max) * hh;
                    const helps = (g.gap > 0) === (f.better === 'higher');
                    return (_jsxs("g", { children: [_jsx("rect", { class: `lagbar ${helps ? 'good' : 'bad'}${g.lag === found ? ' found' : ''}`, x: i * bw + bw * 0.25, width: bw * 0.5, y: g.gap >= 0 ? mid - h : mid, height: Math.max(1, h), rx: 3, style: { opacity: 0.35 + 0.65 * (g.sure ?? 0) } }), _jsx("text", { x: i * bw + bw / 2, y: g.gap >= 0 ? mid - h - 4 : mid + h + 11, "text-anchor": "middle", children: sizeText(g.gap, f.unit) })] }, g.lag));
                }), gaps.map((g, i) => _jsx("text", { class: "lane-label", x: i * bw + bw / 2, y: H - 14, "text-anchor": "middle", children: g.lag === 0 ? 'Same day' : `${g.lag} day${g.lag > 1 ? 's' : ''} before` }, `l${g.lag}`)), gaps.map((g, i) => _jsx("text", { x: i * bw + bw / 2, y: H - 2, "text-anchor": "middle", children: g.sure != null ? `${pct(g.sure)} sure` : '' }, `s${g.lag}`))] }) }));
}
export function EvidenceCard({ f, p }) {
    const [open, setOpen] = useState(false);
    const dots = useMemo(() => (open ? dayDots(p, f) : []), [open, p, f]);
    return (_jsxs("details", { class: "card evidence-card", onToggle: (e) => setOpen(e.currentTarget.open), children: [_jsxs("summary", { children: [_jsx("h2", { style: { display: 'inline', margin: 0 }, children: "Show the days" }), " ", _jsx("span", { class: "small muted", children: "each day behind this finding" })] }), open && (_jsxs("div", { class: "stack", style: { marginTop: '10px' }, children: [dots.length >= 6 ? _jsx(DotStrip, { dots: dots, f: f }) : _jsx("div", { class: "small muted", children: "Too few days in the last 12 months to show." }), _jsxs("div", { class: "small muted", children: ["Last 12 months, plain values of ", lc(f.outcomeLabel), lagOf(f) ? `, with the habit ${lagOf(f)} days before and not since` : '', ". The finding itself adjusts each day for your trend and pulls lucky gaps back, so its number can differ a little from these middles."] }), _jsx("h3", { style: { margin: '8px 0 0', fontSize: '15px' }, children: "When does it show up?" }), _jsx(LagBars, { f: f, p: p }), _jsx("div", { class: "small muted", children: "The same read with the habit on the day, or 1 to 3 days before (and not since). Fainter bars are less sure. The outlined bar is how this finding was read." })] }))] }));
}
