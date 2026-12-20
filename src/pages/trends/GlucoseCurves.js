import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { loadReadings } from '../../data/glucoseReadings';
import { afterFastBreaks, agp, timeInRange, variability } from '../../calc/agp';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate } from '../../ui/format';
import { Card } from './common';
// The 5-minute CGM readings: your typical day (AGP), time in range, how
// steady it is, and the hours after breaking each fast. The readings tab is
// only read here, and kept on the device for 6 hours.
function useWidth() {
    const box = useRef(null);
    const [W, setW] = useState(600);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return [box, W];
}
export function AgpChart({ pts }) {
    const [box, W] = useWidth();
    const [hover, setHover] = useState(null);
    const H = 210, L = 30, R = 8, T = 8, B = 20;
    const top = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.p95)) + 0.5));
    const lo = Math.min(3, Math.floor(Math.min(...pts.map((p) => p.p5))));
    const x = (h) => L + (h / 24) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (top - lo)) * (H - T - B);
    const area = (a, b) => `M${pts.map((p) => `${x(p.h).toFixed(1)},${y(p[a]).toFixed(1)}`).join('L')}L${[...pts].reverse().map((p) => `${x(p.h).toFixed(1)},${y(p[b]).toFixed(1)}`).join('L')}Z`;
    const line = `M${pts.map((p) => `${x(p.h).toFixed(1)},${y(p.p50).toFixed(1)}`).join('L')}`;
    const pick = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const h = (((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * 24;
        setHover(pts.reduce((a, b) => (Math.abs(b.h - h) < Math.abs(a.h - h) ? b : a)));
    };
    const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
    const show = hover ?? null;
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart agp", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Typical day: glucose by time of day", onPointerMove: pick, onPointerDown: pick, onPointerLeave: () => setHover(null), children: [_jsx("rect", { class: "agp-range", x: L, y: y(7.8), width: W - L - R, height: y(3.9) - y(7.8) }), [3.9, 7.8, 10].filter((v) => v <= top).map((v) => _jsxs("g", { children: [_jsx("line", { class: "grid", x1: L, x2: W - R, y1: y(v), y2: y(v) }), _jsx("text", { x: L - 4, y: y(v) + 4, "text-anchor": "end", children: v })] }, v)), [0, 6, 12, 18, 24].map((h) => _jsx("text", { x: x(h), y: H - 4, "text-anchor": h === 0 ? 'start' : h === 24 ? 'end' : 'middle', children: `${String(h % 24).padStart(2, '0')}:00` }, h)), _jsx("path", { class: "agp-outer", d: area('p95', 'p5') }), _jsx("path", { class: "agp-inner", d: area('p75', 'p25') }), _jsx("path", { class: "agp-mid", d: line }), show && _jsx("line", { class: "cursor", x1: x(show.h), x2: x(show.h), y1: T, y2: H - B })] }), _jsx("div", { class: "chart-tip", children: show ? _jsxs("span", { children: [_jsx("b", { children: clock(show.h) }), " \u00B7 middle ", fmt(show.p50, 1), " \u00B7 most days ", fmt(show.p25, 1), "\u2013", fmt(show.p75, 1), " \u00B7 nearly all ", fmt(show.p5, 1), "\u2013", fmt(show.p95, 1), " mmol/L"] }) : _jsx("span", { class: "muted", children: "Tap the chart to read a time of day." }) }), _jsxs("div", { class: "legend", children: [_jsxs("span", { children: [_jsx("i", { class: "agpk mid" }), "Middle day"] }), _jsxs("span", { children: [_jsx("i", { class: "agpk inner" }), "Half of days"] }), _jsxs("span", { children: [_jsx("i", { class: "agpk outer" }), "9 in 10 days"] }), _jsxs("span", { children: [_jsx("i", { class: "agpk range" }), "Target 3.9\u20137.8"] })] })] }));
}
export function TirBar({ label, days }) {
    const t = timeInRange(days);
    const parts = [
        { k: 'vlow', v: t.veryLow, name: 'under 3.0' }, { k: 'low', v: t.low, name: '3.0–3.9' }, { k: 'in', v: t.inRange, name: '3.9–7.8' },
        { k: 'high', v: t.high, name: '7.8–10' }, { k: 'vhigh', v: t.veryHigh, name: 'over 10' },
    ];
    return (_jsxs("div", { class: "tir", children: [_jsxs("div", { class: "between small", children: [_jsx("b", { children: label }), _jsxs("span", { children: [fmt(t.inRange, 0, '%'), " in range"] })] }), _jsx("div", { class: "tir-bar", role: "img", "aria-label": parts.map((p) => `${p.name}: ${fmt(p.v, 0, '%')}`).join(', '), children: parts.filter((p) => p.v > 0).map((p) => _jsx("span", { class: `tir-${p.k}`, style: { width: `${p.v}%` }, title: `${p.name}: ${fmt(p.v, 1, '%')}` }, p.k)) }), _jsx("div", { class: "small muted", children: parts.filter((p) => p.k !== 'in' && p.v >= 0.5).map((p) => `${p.name} ${fmt(p.v, 0, '%')}`).join(' · ') || 'Everything in range.' })] }));
}
export function FastBreakChart({ breaks }) {
    const [box, W] = useWidth();
    const [pick, setPick] = useState(null);
    const H = 180, L = 30, R = 8, T = 8, B = 20;
    const rises = breaks.flatMap((b) => b.points.map((p) => p.v - b.start));
    const hi = Math.max(2, Math.ceil(Math.max(...rises)));
    const lo = Math.min(-1, Math.floor(Math.min(...rises)));
    const x = (m) => L + (m / 180) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart agp", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Glucose rise after breaking each fast", children: [[lo, 0, 2, hi].filter((v, i, a) => a.indexOf(v) === i).map((v) => _jsxs("g", { children: [_jsx("line", { class: v === 0 ? 'grid zero' : 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), _jsx("text", { x: L - 4, y: y(v) + 4, "text-anchor": "end", children: v > 0 ? `+${v}` : v })] }, v)), [0, 60, 120, 180].map((m) => _jsx("text", { x: x(m), y: H - 4, "text-anchor": m === 0 ? 'start' : m === 180 ? 'end' : 'middle', children: m === 0 ? 'first bite' : `${m / 60} h` }, m)), breaks.map((b) => (_jsx("path", { class: `fb-line${pick === b ? ' picked' : ''}${b.rise >= 2 ? ' big' : ''}`, d: `M${b.points.map((p) => `${x(p.min).toFixed(1)},${y(p.v - b.start).toFixed(1)}`).join('L')}`, onPointerDown: () => setPick(b), onPointerEnter: () => setPick(b) }, b.date + b.at)))] }), _jsx("div", { class: "chart-tip", children: pick ? _jsxs("span", { children: [_jsxs("b", { children: [shortDate(pick.date), " ", pick.at] }), " \u00B7 from ", fmt(pick.start, 1), " up ", fmt(pick.rise, 1), " to ", fmt(pick.peak, 1), " mmol/L", _jsx("a", { class: "open-day", href: `#/day/${pick.date}`, children: "Open this day \u203A" })] }) : _jsx("span", { class: "muted", children: "Tap a line to see which day. Orange lines rose 2 or more." }) })] }));
}
export function GlucoseCurves() {
    const { model, config } = useApp();
    const [days, setDays] = useState(undefined);
    const [err, setErr] = useState(null);
    const [sensor, setSensor] = useState('');
    const sheetId = config.healthSheetId;
    const tabName = model?.settings.tabs.glucoseReadings ?? 'Glucose readings';
    useEffect(() => {
        if (!sheetId)
            return;
        let live = true;
        loadReadings(sheetId, tabName).then((d) => live && setDays(d), (e) => live && setErr(e.message));
        return () => { live = false; };
    }, [sheetId, tabName]);
    const sensors = useMemo(() => [...new Set((days ?? []).map((d) => d.sensor))], [days]);
    const chosen = useMemo(() => (days ?? []).filter((d) => !sensor || d.sensor === sensor), [days, sensor]);
    // Whole days only for the profile and figures; part days skew the time of day.
    const whole = useMemo(() => chosen.filter((d) => d.values.filter((v) => v != null).length >= 260), [chosen]);
    const pts = useMemo(() => agp(whole), [whole]);
    const vr = useMemo(() => variability(whole), [whole]);
    const breaks = useMemo(() => (model ? afterFastBreaks(chosen, model.fasts) : []), [chosen, model]);
    if (err)
        return _jsxs("div", { class: "card muted small", children: ["Couldn't read the ", tabName, " tab: ", err] });
    if (days === undefined)
        return _jsx("div", { class: "card muted small", children: "Loading your 5-minute readings\u2026" });
    if (days === null || !days.length)
        return null;
    const sensorName = (s) => (s ? `Sensor ${s}` : 'All');
    return (_jsxs(_Fragment, { children: [_jsx(Card, { title: "Your typical day", right: sensors.length > 1 ? _jsx("div", { class: "seg", role: "group", "aria-label": "Sensor", children: ['', ...sensors].map((s) => _jsx("button", { "aria-pressed": sensor === s ? 'true' : 'false', onClick: () => setSensor(s), children: s ? `Sensor ${s}` : 'All' }, s || 'all')) }) : undefined, note: `${whole.length} whole days of 5-minute readings${sensor ? ` from ${sensorName(sensor).toLowerCase()}` : ''}, folded onto one day. Overnight is the part a daily average hides.`, children: pts.length > 20 ? _jsx(AgpChart, { pts: pts }) : _jsx("div", { class: "small muted", children: "Not enough whole days yet." }) }), _jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Average", value: fmt(vr.mean, 1, 'mmol/L'), sub: `${sensorName(sensor)}, whole days` }), _jsx(Tile, { label: "Steadiness (CV)", value: fmt(vr.cv, 0, '%'), sub: vr.cv == null ? '' : vr.cv <= 20 ? 'very steady (under 20%)' : vr.cv < 36 ? 'steady (under 36%)' : 'swings a lot', subClass: vr.cv != null && vr.cv < 36 ? 'good' : 'bad' }), _jsx(Tile, { label: "Estimated HbA1c (GMI)", value: fmt(vr.gmi, 1, '%'), sub: "from the average, not a lab test" })] }), _jsx(Card, { title: "Time in range", note: "Share of all 5-minute readings. The usual aim is over 70% in 3.9\u20137.8 (for people without diabetes, most days sit well above 90%).", children: _jsx("div", { class: "stack", children: (sensors.length > 1 && !sensor ? sensors : [sensor]).map((s) => _jsx(TirBar, { label: sensorName(s), days: chosen.filter((d) => !s || d.sensor === s) }, s || 'all')) }) }), breaks.length >= 2 && (_jsx(Card, { title: "After breaking a fast", note: `${breaks.length} fasts broken on sensor days, each from its first bite (taken from your Fasts tab), as the rise from where it started. A rise under 2 is gentle.`, children: _jsx(FastBreakChart, { breaks: breaks }) }))] }));
}
