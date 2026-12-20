import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, isoToSerial } from '../../data/dates';
import { weighIns } from '../../calc/weight';
import { energyUse, goalCone, realPace, trendLine } from '../../calc/weightTrend';
import { Tile } from '../../ui/Tile';
import { fmt, monthYear, shortDate } from '../../ui/format';
import { Card } from './common';
// Trend weight on the Weight topic: weigh-ins as dots, the smoothed trend as
// a line, and a cone for where the last 5 weeks' real pace is heading.
function TrendChart({ pts, cone, goal }) {
    const box = useRef(null);
    const [W, setW] = useState(600);
    const [tip, setTip] = useState(null);
    useEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver === 'undefined')
            return;
        const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const H = 220, L = 38, R = 10, T = 10, B = 22;
    const path = cone?.path ?? [];
    const x0 = isoToSerial(pts[0].date);
    const x1 = isoToSerial(path.length ? path[path.length - 1].date : pts[pts.length - 1].date);
    const ys = [...pts.map((p) => p.kg), ...path.flatMap((p) => [p.lo, p.hi]), ...(goal != null ? [goal] : [])];
    const lo = Math.floor(Math.min(...ys) - 0.3);
    const hi = Math.ceil(Math.max(...ys) + 0.3);
    const x = (d) => L + ((isoToSerial(d) - x0) / Math.max(1, x1 - x0)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const step = Math.max(1, Math.ceil((hi - lo) / 5));
    const ticks = [];
    for (let v = lo; v <= hi; v += step)
        ticks.push(v);
    const line = `M${pts.map((p) => `${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`).join('L')}`;
    const coneD = path.length > 1 ? `M${path.map((p) => `${x(p.date).toFixed(1)},${y(p.hi).toFixed(1)}`).join('L')}L${[...path].reverse().map((p) => `${x(p.date).toFixed(1)},${y(p.lo).toFixed(1)}`).join('L')}Z` : '';
    const midD = path.length > 1 ? `M${path.map((p) => `${x(p.date).toFixed(1)},${y(p.mid).toFixed(1)}`).join('L')}` : '';
    const today = pts[pts.length - 1].date;
    const months = [];
    for (let d = `${pts[0].date.slice(0, 7)}-01`; isoToSerial(d) <= x1; d = addDays(d, 32).slice(0, 7) + '-01')
        if (isoToSerial(d) >= x0)
            months.push(d);
    return (_jsxs("div", { ref: box, children: [_jsxs("svg", { class: "chart wtrend", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Weigh-ins, trend and where the real pace is heading", children: [ticks.map((v) => _jsxs("g", { children: [_jsx("line", { class: "grid", x1: L, x2: W - R, y1: y(v), y2: y(v) }), _jsx("text", { x: L - 4, y: y(v) + 4, "text-anchor": "end", children: v })] }, v)), months.filter((_, i) => months.length < 8 || i % 2 === 0).map((d) => _jsx("text", { x: x(d), y: H - 4, "text-anchor": "middle", children: shortDate(d).replace(/^\d+ /, '') }, d)), goal != null && goal >= lo && _jsxs("g", { children: [_jsx("line", { class: "goal-line", x1: L, x2: W - R, y1: y(goal), y2: y(goal) }), _jsxs("text", { x: W - R, y: y(goal) - 4, "text-anchor": "end", children: ["goal ", goal] })] }), _jsx("line", { class: "grid xgrid", x1: x(today), x2: x(today), y1: T, y2: H - B }), coneD && _jsx("path", { class: "wt-cone", d: coneD }), midD && _jsx("path", { class: "wt-ahead", d: midD }), pts.map((p) => _jsx("circle", { class: "wt-dot", cx: x(p.date), cy: y(p.kg), r: 2.6, onPointerEnter: () => setTip(`${shortDate(p.date)}: ${fmt(p.kg, 1)} kg weighed, trend ${fmt(p.trend, 1)} kg`), onPointerDown: () => setTip(`${shortDate(p.date)}: ${fmt(p.kg, 1)} kg weighed, trend ${fmt(p.trend, 1)} kg`) }, p.date)), _jsx("path", { class: "wt-line", d: line })] }), _jsx("div", { class: "chart-tip small", children: tip ?? 'Dots are weigh-ins, the line is the trend. The shaded cone is where the last 5 weeks\' pace is heading, wider the further out it goes.' })] }));
}
export function WeightTrendCard({ model }) {
    const s = model.settings;
    const all = weighIns(model.days);
    const t = trendLine(all);
    if (t.length < 10)
        return null;
    const last = t[t.length - 1];
    const pace = realPace(t);
    const cone = pace ? goalCone(t, pace, s.goalKg) : null;
    const kcal = new Map();
    for (const d of model.days) {
        const k = d.f['food.kcal'];
        if (typeof k === 'number')
            kcal.set(d.date, k);
    }
    const energy = energyUse(t, kcal);
    const shown = t.filter((p) => p.date >= addDays(last.date, -70));
    const goalText = () => {
        if (s.goalKg == null)
            return { value: '–', sub: 'Set goal weight in Settings' };
        if (!cone)
            return { value: '–', sub: 'needs 3+ weeks of weigh-ins' };
        if (last.trend <= s.goalKg)
            return { value: 'Reached', sub: 'trend is at or under goal' };
        if (!cone.mid)
            return { value: 'Not heading there', sub: 'the trend isn\'t going down' };
        const range = cone.early && cone.late ? (monthYear(cone.early) === monthYear(cone.late) ? '' : `${monthYear(cone.early)} to ${monthYear(cone.late)}`) : cone.early ? `${monthYear(cone.early)} or later` : '';
        return { value: monthYear(cone.mid), sub: range ? `likely ${range}` : 'at the real pace' };
    };
    const g = goalText();
    return (_jsxs(Card, { title: "Trend and real pace", note: "The trend smooths out water and food swings, and follows a steady loss without lagging behind. Real pace is the trend's straight-line change over the last 5 weeks. Energy use = calories logged in the last 4 weeks plus what the trend change says (about 7,700 kcal a kg), so it's only as good as the logging.", children: [_jsxs("div", { class: "tiles", style: { marginBottom: '10px' }, children: [_jsx(Tile, { label: "Trend weight", value: fmt(last.trend, 1, 'kg'), sub: `last weigh-in ${fmt(last.kg, 1)}` }), _jsx(Tile, { label: "Real pace", value: pace ? `${pace.perWeek <= 0 ? '−' : '+'}${fmt(Math.abs(pace.perWeek), 2)} kg` : '–', sub: pace ? `a week, last 5 weeks · you set ${s.goalPaceKgPerWeek}` : 'needs 3+ weeks of weigh-ins', subClass: pace && s.goalPaceKgPerWeek ? (-pace.perWeek >= s.goalPaceKgPerWeek * 0.8 ? 'good' : '') : '' }), _jsx(Tile, { label: "Goal at real pace", value: g.value, sub: g.sub }), _jsx(Tile, { label: "Energy use", value: energy ? `${fmt(Math.round(energy.kcal / 10) * 10, 0)} kcal` : '–', sub: energy ? `a day · you ate ${fmt(Math.round(energy.intake / 10) * 10, 0)} on ${energy.daysLogged} logged days` : 'needs 14+ days of calories in 4 weeks' })] }), _jsx(TrendChart, { pts: shown, cone: cone, goal: s.goalKg })] }));
}
