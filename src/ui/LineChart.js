import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isoToSerial } from '../data/dates';
import { dateTicks } from './dateTicks';
import { shortDate } from './format';
import { PinKey, PinMarks, usePinFilter } from './Pins';
import { pinsText } from '../calc/pins';
const PAD = { l: 36, r: 10, t: 10, b: 22 };
/** Dots plus a line with gaps, an optional dashed goal, and tap/hover to read values. */
export function LineChart({ points, goal, height = 220, unit = '', label, format = (n) => n.toFixed(1), bands = [], zones = [], dayLink = true, pins = [], pinKey = true }) {
    const [hover, setHover] = useState(null);
    const pf = usePinFilter(pins);
    const svg = useRef(null);
    const box = useRef(null);
    // Draw at the real pixel width so text and lines stay the same size on every screen.
    const [W, setW] = useState(640);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const geo = useMemo(() => {
        if (!points.length)
            return null;
        const xs = points.map((p) => isoToSerial(p.date));
        const ys = points.flatMap((p) => [p.dot, p.line]).filter((v) => v != null);
        if (goal != null)
            ys.push(goal);
        const x0 = Math.min(...xs);
        const x1 = Math.max(...xs, x0 + 1);
        let y0 = Math.min(...ys);
        let y1 = Math.max(...ys);
        const pad = Math.max((y1 - y0) * 0.08, 0.5);
        y0 -= pad;
        y1 += pad;
        // Round gridlines: 1, 2 or 5 times a power of ten, about four of them.
        const raw = (y1 - y0) / 4;
        const p10 = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? raw;
        const ticks = [];
        for (let t = Math.ceil(y0 / step) * step; t <= y1; t += step)
            ticks.push(Number(t.toFixed(6)));
        const H = height;
        const sx = (x) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
        const sy = (y) => PAD.t + (1 - (y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
        const paths = [];
        let cur = '';
        points.forEach((p, i) => {
            if (p.line == null)
                return;
            const cmd = !cur || p.breakBefore ? 'M' : 'L';
            if (cmd === 'M' && cur) {
                paths.push(cur);
                cur = '';
            }
            cur += `${cmd}${sx(xs[i]).toFixed(1)},${sy(p.line).toFixed(1)}`;
        });
        if (cur)
            paths.push(cur);
        return { xs, sx, sy, paths, ticks, H, x0, x1, y0, y1 };
    }, [points, goal, height, W]);
    if (!geo)
        return _jsx("div", { ref: box, class: "muted small", children: "No data yet." });
    const pick = (clientX) => {
        const el = svg.current;
        if (!el)
            return;
        const r = el.getBoundingClientRect();
        const x = ((clientX - r.left) / r.width) * W;
        let best = 0;
        let bestD = Infinity;
        geo.xs.forEach((v, i) => {
            const d = Math.abs(geo.sx(v) - x);
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        });
        setHover(best);
    };
    const h = hover != null ? points[hover] : points[points.length - 1];
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { ref: svg, class: "chart", viewBox: `0 0 ${W} ${geo.H}`, role: "img", "aria-label": label, onPointerMove: (e) => pick(e.clientX), onPointerDown: (e) => pick(e.clientX), onPointerLeave: () => setHover(null), children: [zones.map((z) => {
                        const lo = Math.max(z.from, geo.y0);
                        const hi = Math.min(z.to, geo.y1);
                        if (hi <= lo)
                            return null;
                        const top = geo.sy(hi);
                        const h = geo.sy(lo) - top;
                        return (_jsxs("g", { children: [_jsx("rect", { class: `zone zone-${z.kind}`, x: PAD.l, y: top, width: W - PAD.l - PAD.r, height: h }), h > 13 && _jsx("text", { class: "zone-label", x: W - PAD.r - 4, y: top + 12, "text-anchor": "end", children: z.label })] }, z.label));
                    }), geo.ticks.map((t) => (_jsxs("g", { children: [_jsx("line", { class: "grid", x1: PAD.l, x2: W - PAD.r, y1: geo.sy(t), y2: geo.sy(t) }), _jsx("text", { x: PAD.l - 6, y: geo.sy(t) + 4, "text-anchor": "end", children: format(t) })] }, t))), dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => _jsx("line", { class: "grid xgrid", x1: geo.sx(t.x), x2: geo.sx(t.x), y1: PAD.t, y2: geo.H - PAD.b }, `g${t.x}`)), _jsx(Bands, { bands: bands, x0: geo.x0, x1: geo.x1, sx: geo.sx, top: PAD.t, bottom: geo.H - PAD.b }), _jsx(PinMarks, { pins: pf.shown, x0: geo.x0, x1: geo.x1, sx: geo.sx, bottom: geo.H - PAD.b }), goal != null && _jsx("line", { class: "goal", x1: PAD.l, x2: W - PAD.r, y1: geo.sy(goal), y2: geo.sy(goal) }), points.map((p, i) => (p.dot != null ? _jsx("circle", { class: "dot", cx: geo.sx(geo.xs[i]), cy: geo.sy(p.dot), r: 3 }, i) : null)), geo.paths.map((d, i) => _jsx("path", { class: "line", d: d }, i)), hover != null && _jsx("line", { class: "cursor", x1: geo.sx(geo.xs[hover]), x2: geo.sx(geo.xs[hover]), y1: PAD.t, y2: geo.H - PAD.b }), dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => {
                        const x = geo.sx(t.x);
                        const anchor = x < PAD.l + 24 ? 'start' : x > W - PAD.r - 24 ? 'end' : 'middle';
                        return (_jsx("g", { children: _jsx("text", { x: x, y: geo.H - 4, "text-anchor": anchor, children: t.label }) }, t.x));
                    })] }), _jsx("div", { class: "chart-tip", "aria-live": "polite", children: h && (_jsxs("span", { children: [_jsxs("b", { children: [shortDate(h.date), geo.x1 - geo.x0 > 300 ? ` ${h.date.slice(0, 4)}` : ''] }), h.dot != null && _jsxs(_Fragment, { children: [" \u00B7 ", format(h.dot), unit && ` ${unit}`] }), h.line != null && _jsxs("span", { class: "muted", children: [" \u00B7 avg ", format(h.line)] }), pinsText(pf.shown, isoToSerial(h.date)) && _jsxs("span", { class: "pin-text", children: [" \u00B7 ", pinsText(pf.shown, isoToSerial(h.date))] }), dayLink && _jsx("a", { class: "open-day", href: `#/day/${h.date}`, children: "Open this day \u203A" })] })) }), pinKey && _jsx(PinKey, { pins: pins, hidden: pf.hidden, toggle: pf.toggle })] }));
}
/** Shaded x-ranges with a kind label; x in the chart's own units, half a unit either side. */
export function Bands({ bands, x0, x1, sx, top, bottom }) {
    return (_jsx(_Fragment, { children: bands.map((b, i) => {
            const a = Math.max(b.x0 - 0.5, x0);
            const z = Math.min(b.x1 + 0.5, x1);
            if (z <= a)
                return null;
            const w = sx(z) - sx(a);
            return (_jsxs("g", { children: [_jsx("rect", { class: `band ${b.kind.toLowerCase()}`, x: sx(a), y: top, width: Math.max(w, 2), height: bottom - top }), w > 34 && _jsx("text", { class: "band-label", x: sx(a) + 3, y: top + 11, children: b.kind })] }, i));
        }) }));
}
