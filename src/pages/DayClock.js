import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso } from '../data/dates';
import { dateOf, nowSerial, runningFast, serialFrom, timeOf } from '../data/fasts';
import { bedToLights } from '../data/sleepTimes';
import { biteBuckets, biteToBed, clockWindow, dayHabits, fastAt, noonWindow, spans, upToFood } from '../calc/day';
import { hm } from '../calc/fasts';
import { openBedTap } from '../data/store';
import { Tile } from '../ui/Tile';
import { fmt } from '../ui/format';
// The day clock, midnight at the top. The outer ring is one fast: dark orange
// from the last bite to now, light orange from now to the target (or, while
// eating, the fast that just ended). The inner ring is the last 24 hours of sleep is only sleep (blue asleep, light blue in bed
// awake, grey while up). Oura's times win once they sync; your own Bed and Up
// taps are kept and listed under the clock.
const COLORS = {
    eat: 'var(--grid)',
    fast: 'var(--fast-ring)',
    target: 'var(--fast-light)',
    bed: 'var(--sleep-light)',
    sleep: 'var(--sleep-ring)',
};
const C = 150;
const R_FOOD = 120;
const R_SLEEP = 84;
const W = 20;
/** Point on a ring for a sheet serial (its clock time; midnight at the top). */
function pt(s, r) {
    const a = (s - Math.floor(s)) * 2 * Math.PI - Math.PI / 2;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
}
function arc(a, b, r) {
    if (b - a >= 1 - 1e-6)
        return `M ${C} ${C - r} A ${r} ${r} 0 1 1 ${C - 0.01} ${C - r}`;
    const [x1, y1] = pt(a, r);
    const [x2, y2] = pt(b, r);
    const large = b - a > 0.5 ? 1 : 0;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
/** Latest night that has started by now. */
export function lastNight(nights, now) {
    for (let i = nights.length - 1; i >= 0; i--) {
        const n = nights[i];
        if ((n.bed ?? n.up ?? Infinity) <= now)
            return n;
    }
    return null;
}
export function DayClockCard({ model, now, onEnd }) {
    const { sleepOp, toast } = useApp();
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(false);
    const today = todayIso();
    const goal = model.settings.fastGoalHours;
    const run = runningFast(model.fasts);
    const target = run ? run.target ?? goal : null;
    const targetAt = run && target != null ? run.start + target / 24 : null;
    const win = clockWindow(now);
    const lastDone = [...model.fasts].reverse().find((f) => f.end != null && !f.leaveOut) ?? null;
    // The outer ring is one fast: the running one, dark orange so far and light orange on to the
    // target (past midnight if need be). While eating, it shows the fast that just ended.
    const fastFrom = run ? Math.max(run.start, win.from) : lastDone?.end != null && lastDone.end > win.from ? Math.max(lastDone.start, win.from) : null;
    const done = fastFrom == null ? null : { a: fastFrom, b: run ? now : lastDone.end };
    const ahead = run && targetAt != null && targetAt > now && fastFrom != null ? { a: now, b: Math.min(targetAt, fastFrom + 1 - 0.5 / 24) } : null;
    const parts = spans(model.fasts, model.nights, win.from, win.to, now, goal);
    const night = lastNight(model.nights, now);
    const open = openBedTap(model, now);
    const asleepNow = !!open;
    const hour = Number(timeOf(now).slice(0, 2));
    const bedtime = !asleepNow && (hour >= 20 || hour < 3);
    const lightsOut = open?.lights ?? null;
    const tap = async (kind) => {
        setBusy(true);
        try {
            const at = nowSerial();
            await sleepOp(kind === 'bed' ? { kind: 'bed', at } : kind === 'lights' ? { kind: 'lights', bed: open?.bed ?? null, at } : { kind: 'up', bed: open?.bed ?? null, at });
            toast(kind === 'bed' ? `Bed at ${timeOf(at)} saved. Tap Lights out when you settle.` : kind === 'lights' ? `Lights out at ${timeOf(at)} saved. Good night.` : `Up at ${timeOf(at)} saved.`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save.');
        }
        finally {
            setBusy(false);
        }
    };
    const ticks = Array.from({ length: 24 }, (_, h) => {
        const s = h / 24;
        const major = h % 6 === 0;
        const [x1, y1] = pt(s, R_FOOD + 15);
        const [x2, y2] = pt(s, R_FOOD + (major ? 24 : 20));
        return _jsx("line", { x1: x1, y1: y1, x2: x2, y2: y2, stroke: "var(--muted)", "stroke-width": major ? 2 : 1 }, h);
    });
    const labels = [[0, 'midnight'], [6, '6 am'], [12, 'noon'], [18, '6 pm']].map(([h, text]) => {
        const [x, y] = pt(h / 24, R_FOOD + 37);
        return _jsx("text", { x: x, y: y, "text-anchor": "middle", "dominant-baseline": "middle", "font-size": "11", "font-weight": "600", fill: "var(--muted)", children: text }, h);
    });
    const [nx, ny] = pt(now, R_FOOD);
    const ring = (kind) => parts.filter((p) => p.kind === kind);
    const lastBite = run?.start ?? null;
    const bedGap = night?.bed != null ? (() => { const f = fastAt(model.fasts, night.bed, now); return f ? (night.bed - f.start) * 24 : null; })() : null;
    const sinceUp = night?.up != null && run && night.up > run.start ? (now - night.up) * 24 : null;
    const upFood = night?.up != null && lastDone?.end != null && lastDone.end > night.up && lastDone.start < night.up ? (lastDone.end - night.up) * 24 : null;
    const slept = night?.sleepMin != null ? night.sleepMin / 60 : night?.bed != null && night.up != null ? (night.up - night.bed) * 24 : null;
    const describe = [
        run ? `fasting ${hm((now - run.start) * 24)}` : lastDone?.end != null ? `eating since ${timeOf(lastDone.end)}` : '',
        night?.bed != null ? `bed ${timeOf(night.bed)}` : '',
        night?.up != null ? `up ${timeOf(night.up)}` : '',
    ].filter(Boolean).join(', ');
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "card stack", style: { gap: '10px', alignItems: 'center' }, children: [_jsxs("div", { class: "day-clock", children: [_jsxs("svg", { viewBox: "-46 -30 392 360", role: "img", "aria-label": `Midnight at the top. Outer ring this fast and the time to its target, inner ring sleep over the last 24 hours: ${describe || 'nothing logged yet'}`, children: [_jsx("circle", { cx: C, cy: C, r: R_FOOD, fill: "none", stroke: "var(--grid)", "stroke-width": W }), _jsx("circle", { cx: C, cy: C, r: R_SLEEP, fill: "none", stroke: "var(--grid)", "stroke-width": W }), ticks, labels, done && _jsx("path", { d: arc(done.a, done.b, R_FOOD), fill: "none", stroke: COLORS.fast, "stroke-width": W }), ahead && _jsx("path", { d: arc(ahead.a, ahead.b, R_FOOD), fill: "none", stroke: COLORS.target, "stroke-width": W }), ['bed', 'sleep'].flatMap((k) => ring(k).map((p, i) => _jsx("path", { d: arc(p.a, p.b, R_SLEEP), fill: "none", stroke: COLORS[k], "stroke-width": W }, `${k}${i}`))), done && run?.start === done.a && dot(done.a, R_FOOD, 'var(--fast-ring)'), done && !run && dot(done.a, R_FOOD, 'var(--fast-ring)'), done && !run && dot(done.b, R_FOOD, 'var(--fast-ring)'), ahead && ahead.b === targetAt && dot(ahead.b, R_FOOD, 'var(--fast-ring)'), ends(ring('bed'), R_SLEEP, 'var(--sleep-ring)', now, win.from), _jsx("circle", { cx: nx, cy: ny, r: "8", fill: "var(--ink)", stroke: "var(--card)", "stroke-width": "3" })] }), _jsxs("div", { class: "day-clock-center", children: [_jsx("div", { class: "ring-label", style: { color: 'var(--fast-ring)' }, children: run ? 'Fasting' : 'Eating window' }), _jsx("div", { class: "day-clock-big", children: hm(run ? (now - run.start) * 24 : lastDone?.end != null ? (now - lastDone.end) * 24 : 0) }), run && target != null && (_jsx("div", { style: { fontSize: '12px', fontWeight: 600, color: (now - run.start) * 24 >= target ? 'var(--good)' : 'var(--warn-ink)' }, children: (now - run.start) * 24 >= target ? `${target} h target met` : `${hm(target - (now - run.start) * 24)} to ${target} h` })), (slept != null || asleepNow) && (_jsxs(_Fragment, { children: [_jsx("div", { class: "ring-label", style: { color: 'var(--sleep-ring)', marginTop: '8px' }, children: asleepNow ? 'In bed' : 'Slept' }), _jsx("div", { class: "day-clock-mid", children: asleepNow && open?.bed != null ? `since ${timeOf(open.bed)}` : hm(slept) })] }))] })] }), _jsxs("div", { class: "small muted", style: { fontWeight: 500 }, children: ["Now ", timeOf(now), ". Outer: ", run ? 'this fast' : 'your last fast', ". Inner: sleep, last 24 hours."] }), _jsxs("div", { class: "clock-legend", children: [_jsxs("span", { children: [_jsx("i", { style: { background: 'var(--fast-ring)' } }), "Fasted so far"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--fast-light)' } }), "Still to target"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--sleep-ring)' } }), "Asleep"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--sleep-light)' } }), "In bed, awake"] })] }), _jsxs("div", { class: "small muted", style: { textAlign: 'center' }, children: ["Grey means eating (outer) or up (inner). ", _jsx("a", { href: `#/day/${today}`, style: { fontWeight: 600 }, children: "Open today \u203A" }), " \u00B7 ", _jsx("a", { href: "#/trends/sleep", style: { fontWeight: 600 }, children: "Last 3 weeks \u203A" })] })] }), _jsxs("div", { class: "card", style: { padding: '4px 16px 10px' }, children: [run && lastBite != null && _jsx(TimeRow, { color: "var(--fast-ring)", label: "Fast started (last bite)", value: when(lastBite, today) }), !run && lastDone?.end != null && _jsx(TimeRow, { color: "var(--fast-ring)", label: "Fast ended (first food)", value: when(lastDone.end, today), note: `after a ${hm((lastDone.end - lastDone.start) * 24)} ${lastDone.short ? 'short ' : ''}fast` }), night?.bed != null && _jsx(TimeRow, { color: "var(--sleep-ring)", label: "Bed", value: when(night.bed, today), note: bedNote(night), onEdit: () => setEditing(true) }), open && night?.from !== 'You' && _jsx(TimeRow, { color: "var(--sleep-light)", label: "Bed (your tap)", value: when(open.bed, today), note: "waiting for I'm up" }), (lightsOut ?? night?.tap?.lights) != null && _jsx(TimeRow, { color: "var(--sleep-ring)", label: "Lights out", value: when((lightsOut ?? night?.tap?.lights), today), note: lightsNote(open ?? night?.tap), onEdit: () => setEditing(true) }), night?.up != null && _jsx(TimeRow, { color: "var(--sleep-ring)", label: "Up", value: when(night.up, today), note: sourceNote(night, 'up'), onEdit: () => setEditing(true) }), run && targetAt != null && _jsx(TimeRow, { color: "var(--fast-light)", label: `Target ${target} h`, value: when(targetAt, today), note: targetAt > now ? `in ${hm((targetAt - now) * 24)}` : 'reached' }), _jsx("div", { class: "small muted", style: { paddingTop: '8px' }, children: [
                            bedGap != null ? `Last bite to bed: ${hm(bedGap)}.` : '',
                            sinceUp != null ? `Up to first food: so far ${hm(sinceUp)}.` : upFood != null ? `Up to first food: ${hm(upFood)}.` : '',
                        ].filter(Boolean).join(' ') || 'Times show here as you log fasts and sleep.' })] }), editing && (_jsx(SleepEdit, { tap: night?.tap ?? open ?? undefined, fallback: night ? { bed: night.bed, up: night.up } : { bed: null, up: null }, oura: night?.from === 'Oura', onDone: () => setEditing(false) })), onEnd && run && _jsx("button", { class: "btn primary block", onClick: onEnd, children: "End fast" }), _jsxs("div", { class: "sleep-taps", children: [_jsx("button", { class: `btn ${bedtime ? 'soft' : ''}`, disabled: busy || asleepNow, onClick: () => tap('bed'), children: asleepNow ? 'In bed ✓' : 'Going to bed' }), _jsx("button", { class: `btn ${asleepNow && lightsOut == null ? 'primary' : ''}`, disabled: busy || lightsOut != null, onClick: () => tap('lights'), children: lightsOut != null ? 'Lights out ✓' : 'Lights out' }), _jsx("button", { class: `btn ${lightsOut != null ? 'soft' : ''}`, disabled: busy, onClick: () => tap('up'), children: "I'm up" })] }), _jsx("div", { class: "small muted", children: "Tap Going to bed when you get into bed (reading, phone, TV), then Lights out when you settle to sleep. Skip either one and a single tap counts as both. Your taps go in the Sleep times tab and show straight away. Once Oura syncs that night, its times take over on the clock, and your taps stay listed beside them." })] }));
}
/** End dots for each stretch on a ring; the edge of the window isn't an end. */
function ends(ps, r, color, now, from) {
    const pts = [];
    const sorted = [...ps].sort((a, b) => a.a - b.a);
    sorted.forEach((p, i) => {
        const prev = sorted[i - 1];
        const next = sorted[i + 1];
        if ((!prev || Math.abs(prev.b - p.a) > 1e-6) && Math.abs(p.a - from) > 1e-6)
            pts.push(p.a);
        if ((!next || Math.abs(next.a - p.b) > 1e-6) && Math.abs(p.b - now) > 1e-6)
            pts.push(p.b);
    });
    return pts.map((s, i) => {
        const [x, y] = pt(s, r);
        return _jsx("circle", { cx: x, cy: y, r: "5", fill: "var(--card)", stroke: color, "stroke-width": "2.5" }, `${r}-${i}`);
    });
}
function dot(s, r, color) {
    const [x, y] = pt(s, r);
    return _jsx("circle", { cx: x, cy: y, r: "5", fill: "var(--card)", stroke: color, "stroke-width": "2.5" });
}
function bedNote(n) {
    const asleep = n.from === 'Oura' && n.bed != null && n.latencyMin ? `asleep ${timeOf(n.bed + n.latencyMin / 1440)} · ` : '';
    return asleep + sourceNote(n, 'bed');
}
function lightsNote(t) {
    const m = t ? bedToLights(t) : null;
    return m != null ? `${m} min after bed · your tap` : 'your tap';
}
function sourceNote(n, which) {
    if (n.from === 'You')
        return 'your tap';
    const t = n.tap?.[which];
    if (t == null)
        return 'Oura';
    return `Oura · you tapped ${timeOf(t)}`;
}
function TimeRow({ color, label, value, note, onEdit }) {
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { class: "time-dot", style: { background: color } }), _jsxs("span", { children: [label, onEdit && _jsx("span", { class: "small", style: { display: 'block', color: 'var(--accent)', fontWeight: 600 }, children: "Edit" })] }), _jsxs("span", { style: { textAlign: 'right' }, children: [_jsx("b", { children: value }), note && _jsx("span", { class: "small muted", style: { display: 'block' }, children: note })] })] }));
    return onEdit ? _jsx("button", { type: "button", class: "time-row as-button", onClick: onEdit, children: body }) : _jsx("div", { class: "time-row", children: body });
}
/** Change your own bed and up times for a night. Oura's times stay as Oura recorded them. */
function SleepEdit({ tap, fallback, oura, onDone }) {
    const { saveSleepTap, toast } = useApp();
    const bed0 = tap ? tap.bed : fallback.bed;
    const up0 = tap ? tap.up : fallback.up;
    const [bd, setBd] = useState(bed0 != null ? dateOf(bed0) : '');
    const [bt, setBt] = useState(bed0 != null ? timeOf(bed0) : '');
    const l0 = tap?.lights ?? null;
    const [lt, setLt] = useState(l0 != null ? timeOf(l0) : '');
    const [ud, setUd] = useState(up0 != null ? dateOf(up0) : '');
    const [ut, setUt] = useState(up0 != null ? timeOf(up0) : '');
    const [saving, setSaving] = useState(false);
    const bed = bd && bt ? serialFrom(bd, bt) : null;
    const up = ud && ut ? serialFrom(ud, ut) : null;
    // Lights out: a time after bed (the same evening, or after midnight).
    const lights = bed != null && lt ? (() => { const x = serialFrom(bd, lt); return x == null ? null : x < bed ? x + 1 : x; })() : null;
    const lightsOk = lights == null || ((up == null || lights <= up) && lights - (bed ?? 0) <= 0.5);
    const ok = lightsOk && (bed != null || up != null) && (bed == null || up == null || up > bed) && (up == null || up <= nowSerial() + 1 / 1440);
    const input = (label, type, value, set) => (_jsxs("label", { class: "field", children: [label, _jsx("input", { type: type, value: value, onInput: (e) => set(e.target.value) })] }));
    const save = async () => {
        if (!ok)
            return;
        setSaving(true);
        try {
            const source = tap ? (/edited/i.test(tap.source) ? tap.source : `${tap.source || 'App'}, edited`) : 'Added';
            await saveSleepTap({ bed, up, ...(lights != null ? { lights } : {}), source, note: tap?.note ?? '' }, tap);
            toast('Sleep times saved.');
            onDone();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save.');
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsx("h2", { style: { margin: 0 }, children: "Change your bed and up times" }), _jsx("div", { class: "section-label", children: "Went to bed" }), _jsxs("div", { class: "form-grid", children: [input('Date', 'date', bd, setBd), input('Time', 'time', bt, setBt)] }), _jsx("div", { class: "section-label", children: "Lights out (optional)" }), _jsx("div", { class: "form-grid", children: input('Time', 'time', lt, setLt) }), _jsx("div", { class: "section-label", children: "Got up" }), _jsxs("div", { class: "form-grid", children: [input('Date', 'date', ud, setUd), input('Time', 'time', ut, setUt)] }), !ok && _jsx("div", { class: "small", style: { color: 'var(--bad)' }, children: "Up has to be after bed and lights out, and not in the future." }), bed != null && up != null && up > bed && _jsxs("div", { class: "small muted", children: ["In bed ", hm((up - bed) * 24), "."] }), _jsxs("div", { class: "row", style: { gap: '8px' }, children: [_jsx("button", { class: "btn primary", style: { flex: 1 }, disabled: !ok || saving, onClick: save, children: saving ? 'Saving…' : 'Save' }), _jsx("button", { class: "btn", style: { flex: 1 }, onClick: onDone, children: "Cancel" })] }), _jsx("div", { class: "small muted", children: oura ? "This changes your own times in the Sleep times tab. The clock keeps showing Oura's times for this night, with yours beside them." : 'Saved in the Sleep times tab and marked as edited.' })] }));
}
/** "Today 07:50", "Yesterday 19:15" or "Mon 16 Nov 19:15". */
function when(s, today) {
    const d = dateOf(s);
    const day = d === today ? '' : d === addDays(today, -1) ? 'Yesterday ' : d === addDays(today, 1) ? 'Tomorrow ' : `${formatWithDay(d)} `;
    return `${day}${timeOf(s)}`;
}
// ---------- Your days: the week as strips ----------
export function DayWeek({ model, now }) {
    const today = todayIso();
    const goal = model.settings.fastGoalHours;
    // Evenings: the last 7, oldest first. Each strip runs noon to noon.
    const evenings = Array.from({ length: 7 }, (_, i) => addDays(today, i - 7));
    const habits = dayHabits(model.fasts, model.nights, today, now);
    const gaps = biteToBed(model.fasts, model.nights, now);
    const buckets = biteBuckets(gaps, model.oura.byDate, addDays(today, -180));
    const u2f = upToFood(model.fasts, model.nights);
    const L = 40;
    const W = 340;
    const RW = W - L;
    const rowH = 28;
    const x = (s, from) => L + ((s - from) * RW);
    const shift = habits.lastBiteShift;
    return (_jsxs("div", { class: "page fast", children: [_jsxs("div", { class: "row", style: { gap: '8px', alignItems: 'center' }, children: [_jsx("a", { class: "btn", href: "#/fast", "aria-label": "Back to Fast", children: "\u2039" }), _jsx("h1", { children: "Your days" })] }), _jsxs("div", { class: "card", children: [_jsx("div", { class: "section-label", children: "Last 7 days, noon to noon" }), _jsxs("svg", { viewBox: `0 0 ${W} ${evenings.length * rowH + 22}`, role: "img", "aria-label": "Eating, fasting and sleep for each of the last 7 days", style: { width: '100%', display: 'block', marginTop: '8px' }, children: [evenings.map((d, i) => {
                                const w = noonWindow(d);
                                const y = i * rowH;
                                const ps = spans(model.fasts, model.nights, w.from, w.to, now, goal).filter((p) => p.kind !== 'target' && p.kind !== 'eat');
                                return (_jsxs("g", { children: [_jsx("text", { x: "0", y: y + 13, "font-size": "12", "font-weight": "600", fill: "var(--ink-2)", children: formatWithDay(d).slice(0, 3) }), _jsx("rect", { x: L, y: y + 2, width: RW, height: "14", rx: "4", fill: "var(--grid)" }), ps.filter((p) => p.kind === 'fast').map((p, j) => _jsx("rect", { x: x(p.a, w.from), y: y + 2, width: Math.max(1, (p.b - p.a) * RW), height: "14", fill: COLORS.fast }, j)), _jsx("rect", { x: L, y: y + 18, width: RW, height: "6", rx: "3", fill: "var(--grid)" }), ps.filter((p) => p.kind === 'bed' || p.kind === 'sleep').sort((a, b) => (a.kind === 'bed' ? -1 : 1) - (b.kind === 'bed' ? -1 : 1)).map((p, j) => _jsx("rect", { x: x(p.a, w.from), y: y + 18, width: Math.max(1, (p.b - p.a) * RW), height: "6", rx: "3", fill: COLORS[p.kind] }, `s${j}`))] }, d));
                            }), [12, 18, 0, 6, 12].map((h, i) => (_jsx("text", { x: L + (i * RW) / 4, y: evenings.length * rowH + 16, "text-anchor": i === 0 ? 'start' : i === 4 ? 'end' : 'middle', "font-size": "11", fill: "var(--muted)", children: String(h).padStart(2, '0') }, i)))] }), _jsxs("div", { class: "legend", style: { marginTop: '6px' }, children: [_jsxs("span", { children: [_jsx("i", { style: { background: 'var(--fast-ring)' } }), "Fasting"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--grid)' } }), "Eating"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--sleep-ring)' } }), "Asleep"] }), _jsxs("span", { children: [_jsx("i", { style: { background: 'var(--sleep-light)' } }), "In bed, awake"] })] })] }), _jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Typical last bite", value: habits.lastBite ?? '–', sub: shift == null ? 'last 30 days' : shift === 0 ? 'same as the month before' : `${Math.abs(shift)} min ${shift < 0 ? 'earlier' : 'later'} than the month before`, subClass: shift == null || shift === 0 ? '' : shift < 0 ? 'good' : 'bad' }), _jsx(Tile, { label: "Typical bed", value: habits.bed ?? '–', sub: `${habits.bedNights} nights, last 30 days` }), (() => {
                        const ms = model.days.filter((d) => d.date >= addDays(today, -30) && typeof d.f['day.bedToLights'] === 'number').map((d) => d.f['day.bedToLights']).sort((a, b) => a - b);
                        return ms.length > 0 && _jsx(Tile, { label: "Bed to lights out", value: `${ms[Math.floor(ms.length / 2)]} min`, sub: `typical, ${ms.length} nights you tapped both` });
                    })(), _jsx(Tile, { label: "Last bite to bed", value: habits.biteToBed != null ? hm(habits.biteToBed) : '–', sub: "typical, last 30 days" }), _jsx(Tile, { label: "Up to first food", value: habits.upToFood != null ? hm(habits.upToFood) : '–', sub: `part of your fast · ${[...u2f.keys()].filter((d) => d >= addDays(today, -29)).length} mornings` })] }), _jsxs("div", { class: "card", children: [_jsx("div", { class: "section-label", children: "Last bite to bed and that night" }), _jsx("div", { class: "small muted", style: { marginBottom: '6px' }, children: "Last 6 months. That night's sleep from Oura." }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Last bite to bed" }), _jsx("th", { style: { textAlign: 'right' }, children: "Nights" }), _jsx("th", { style: { textAlign: 'right' }, children: "Sleep score" }), _jsx("th", { style: { textAlign: 'right' }, children: "Lowest HR" })] }) }), _jsx("tbody", { children: buckets.map((b) => (_jsxs("tr", { children: [_jsx("td", { children: b.label }), _jsx("td", { style: { textAlign: 'right' }, children: b.nights }), _jsx("td", { style: { textAlign: 'right' }, children: fmt(b.sleep, 0) }), _jsx("td", { style: { textAlign: 'right' }, children: fmt(b.lowestHr, 0) })] }, b.label))) })] }) }), _jsx("div", { class: "small muted", style: { marginTop: '8px' }, children: "\"Last bite to bed\" is also a habit Findings checks, under Evening." })] })] }));
}
