import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { loadReadings, SLOTS } from '../data/glucoseReadings';
import { fmt } from '../ui/format';
// Glucose on the one-day view: that day's 5-minute readings on the same
// midnight-to-midnight axis as the strip above, with the 3.9–7.8 target and
// the start of each eating window marked. Only loads the readings tab when
// the daily Glucose tab says a sensor was on that day (and uses the 6-hour
// copy on the device when there is one).
const LEFT = 92;
export function dayCurve(days, date) {
    const pts = [];
    for (const d of days) {
        if (d.date !== date)
            continue;
        d.values.forEach((v, i) => { if (v != null)
            pts.push({ h: (i * 24) / SLOTS, v }); });
    }
    return pts.sort((a, b) => a.h - b.h);
}
export function DayGlucose({ date, eats }) {
    const { model, config } = useApp();
    const sheetId = config.healthSheetId;
    const tabName = model?.settings.tabs.glucoseReadings ?? 'Glucose readings';
    const onSensor = !!model?.glucose.some((g) => g.date === date);
    const [pts, setPts] = useState(null);
    const [hover, setHover] = useState(null);
    const box = useRef(null);
    const [W, setW] = useState(640);
    useEffect(() => {
        setPts(null);
        if (!sheetId || !onSensor)
            return;
        let live = true;
        loadReadings(sheetId, tabName).then((d) => live && setPts(d ? dayCurve(d, date) : []), () => live && setPts([]));
        return () => { live = false; };
    }, [sheetId, tabName, date, onSensor]);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, [pts != null && pts.length > 0]);
    if (!onSensor || !pts || pts.length < 12)
        return null;
    const H = 150, T = 8, B = 20, right = 10;
    const top = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.v)) + 0.5));
    const lo = Math.min(3, Math.floor(Math.min(...pts.map((p) => p.v))));
    const x = (h) => LEFT + (h / 24) * (W - LEFT - right);
    const y = (v) => T + (1 - (v - lo) / (top - lo)) * (H - T - B);
    // Break the line where readings are missing for more than 15 minutes.
    let d = '';
    pts.forEach((p, i) => { d += `${i && p.h - pts[i - 1].h <= 0.26 ? 'L' : 'M'}${x(p.h).toFixed(1)},${y(p.v).toFixed(1)}`; });
    const vals = pts.map((p) => p.v);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const inRange = (vals.filter((v) => v >= 3.9 && v <= 7.8).length / vals.length) * 100;
    const peak = pts.reduce((a, b) => (b.v > a.v ? b : a));
    const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
    const pick = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const h = ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - right)) * 24;
        setHover(pts.reduce((a, b) => (Math.abs(b.h - h) < Math.abs(a.h - h) ? b : a)));
    };
    return (_jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Glucose" }), _jsx("a", { class: "small", href: "#/trends/glucose", children: "Your typical day \u203A" })] }), _jsx("div", { ref: box, children: _jsxs("svg", { class: "chart agp", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Glucose through the day", onPointerMove: pick, onPointerDown: pick, onPointerLeave: () => setHover(null), children: [_jsx("rect", { class: "agp-range", x: LEFT, y: y(7.8), width: W - LEFT - right, height: y(3.9) - y(7.8) }), [3.9, 7.8, 10].filter((v) => v <= top).map((v) => _jsxs("g", { children: [_jsx("line", { class: "grid", x1: LEFT, x2: W - right, y1: y(v), y2: y(v) }), _jsx("text", { x: LEFT - 8, y: y(v) + 4, "text-anchor": "end", children: v })] }, v)), [0, 6, 12, 18, 24].map((h) => _jsx("text", { x: x(h), y: H - 4, "text-anchor": h === 0 ? 'start' : h === 24 ? 'end' : 'middle', children: `${String(h % 24).padStart(2, '0')}:00` }, h)), eats.map((h, i) => _jsx("line", { class: "eat-start", x1: x(h), x2: x(h), y1: T, y2: H - B }, i)), _jsx("path", { class: "agp-mid", d: d }), hover && _jsx("circle", { class: "dot-hover", cx: x(hover.h), cy: y(hover.v), r: 4 })] }) }), _jsx("div", { class: "chart-tip small", children: hover ? _jsxs("span", { children: [_jsx("b", { children: clock(hover.h) }), " \u00B7 ", fmt(hover.v, 1), " mmol/L"] }) : _jsxs("span", { children: ["Average ", fmt(mean, 1), " \u00B7 ", fmt(inRange, 0, '%'), " in 3.9\u20137.8 \u00B7 highest ", fmt(peak.v, 1), " at ", clock(peak.h), ". Dashed lines mark eating starts."] }) })] }));
}
