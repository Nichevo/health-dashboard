import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, weekStart } from '../data/dates';
import { BREAKERS, counts, dateOf, fastLength, isShortFast, lastCounted, lastEnded, nowSerial, runningFast, serialFrom, timeOf } from '../data/fasts';
import { FORGOT_AFTER_H, TARGET_PRESETS, clockHms, fastMarkers, fastStreak, hm, usualEndAfter, usualFast } from '../calc/fasts';
import { StatusBar } from '../ui/StatusBar';
import { DayClockCard, DayWeek } from './DayClock';
import { Tile } from '../ui/Tile';
import { fmt } from '../ui/format';
// The Fast tab: start and end a fast with a live timer and a target. The
// running fast is a row in the Fasts tab with no end, so the timer carries on
// when the app is closed and shows on every device.
/** Re-renders every second while mounted. */
function useTick(ms = 1000) {
    const [, set] = useState(0);
    useEffect(() => {
        const id = setInterval(() => set((n) => n + 1), ms);
        return () => clearInterval(id);
    }, [ms]);
    return nowSerial();
}
/** "Today 07:50", "Yesterday 19:15" or "Mon 16 Nov 19:15". */
export function when(s, today = todayIso()) {
    const d = dateOf(s);
    const day = d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : d === addDays(today, 1) ? 'Tomorrow' : formatWithDay(d);
    return `${day} ${timeOf(s)}`;
}
const targetOf = (f, goal) => f?.target ?? goal;
export function FastPage({ sub, arg }) {
    const { model } = useApp();
    if (!model) {
        return (_jsxs("div", { class: "page", children: [_jsx("h1", { children: "Fast" }), _jsx(StatusBar, {})] }));
    }
    if (sub === 'history')
        return _jsx(FastHistory, { model: model });
    if (sub === 'days')
        return _jsx(DayWeek, { model: model, now: nowSerial() });
    if (sub === 'edit' || sub === 'add')
        return _jsx(FastEdit, { model: model, row: sub === 'edit' ? Number(arg) : undefined });
    // #/fast/clock and #/fast/timer open one view directly (Track has a link
    // to each); plain #/fast opens the view used last.
    const pick = sub === 'clock' || sub === 'timer' ? sub : undefined;
    return _jsx(FastTimer, { model: model, pick: pick });
}
// ---------- timer ----------
const DISMISS_KEY = 'hd.fastLongOk';
const VIEW_KEY = 'hd.fastView';
const savedView = () => {
    try {
        return localStorage.getItem(VIEW_KEY) === 'timer' ? 'timer' : 'clock';
    }
    catch {
        return 'clock';
    }
};
const dismissed = (start) => {
    try {
        return localStorage.getItem(DISMISS_KEY) === String(start);
    }
    catch {
        return false;
    }
};
function FastTimer({ model, pick }) {
    const { fastOp, toast } = useApp();
    const now = useTick();
    const today = todayIso();
    const goal = model.settings.fastGoalHours;
    const run = runningFast(model.fasts);
    const last = lastCounted(model.fasts);
    const ended = lastEnded(model.fasts);
    const [nextTarget, setNextTarget] = useState(goal);
    const [ending, setEnding] = useState(false);
    const [breaker, setBreaker] = useState(BREAKERS[0]);
    const [note, setNote] = useState('');
    const [endAt, setEndAt] = useState('');
    const [startAt, setStartAt] = useState('');
    const [busy, setBusy] = useState(false);
    const [, setLongOk] = useState(0);
    const view = pick ?? savedView();
    useEffect(() => {
        if (pick)
            try {
                localStorage.setItem(VIEW_KEY, pick);
            }
            catch { /* ignore */ }
    }, [pick]);
    // Worked out when the fasts change, not on every tick of the timer.
    const streak = useMemo(() => fastStreak(model.fastDaily, goal, today, model.settings.fastMissesPerWeek), [model.fastDaily, goal, today, model.settings.fastMissesPerWeek]);
    const usual = useMemo(() => usualFast(model.fasts), [model.fasts]);
    const act = async (fn, ok) => {
        setBusy(true);
        try {
            await fn();
            toast(ok);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save.');
        }
        finally {
            setBusy(false);
        }
    };
    /** A clock time typed for today, or yesterday when it's later than now. */
    const pastTime = (t) => {
        const s = serialFrom(today, t);
        if (s == null)
            return null;
        return s > now ? s - 1 : s;
    };
    const start = (at) => act(() => fastOp({ kind: 'start', start: at ?? nowSerial(), target: nextTarget === goal ? null : nextTarget }), 'Fast started.');
    const end = (f) => {
        const at = endAt ? pastTime(endAt) : nowSerial();
        if (at == null || at <= f.start) {
            toast('The end has to be after the start.');
            return;
        }
        return act(async () => {
            await fastOp({ kind: 'end', start: f.start, end: at, brokeWith: breaker, note: note.trim(), target: f.target });
            setEnding(false);
            setNote('');
            setEndAt('');
        }, isShortFast({ start: f.start, end: at, countAnyway: f.countAnyway }, model.settings.fastShortHours)
            ? `Short fast saved: ${hm(fastLength({ start: f.start, end: at }))}. It's kept, but not counted.`
            : `Fast saved: ${hm(fastLength({ start: f.start, end: at }))}.`);
    };
    const streakPill = (_jsxs("a", { class: "status-pill", href: "#/fast/history", style: { padding: '8px 12px' }, children: [streak.current, "-day streak"] }));
    const header = (_jsxs("div", { class: "between", children: [_jsxs("div", { children: [_jsx("div", { class: "muted small", style: { fontWeight: 500 }, children: formatWithDay(today) }), _jsx("h1", { children: view === 'clock' ? 'Day clock' : 'Fast timer' })] }), streakPill] }));
    const week = _jsx(WeekDots, { model: model, goal: goal });
    const clock = view === 'clock';
    if (!run) {
        const since = ended?.end != null ? (now - ended.end) * 24 : null;
        const shortOne = ended?.short ? ended : null;
        const lastH = last ? fastLength(last) : null;
        const lastMet = last && lastH != null && lastH >= targetOf(last, goal);
        return (_jsxs("div", { class: "page fast", children: [header, _jsx(StatusBar, {}), clock && _jsx(DayClockCard, { model: model, now: now }), _jsxs("div", { class: "card stack", style: { gap: '14px' }, children: [!clock && _jsxs("div", { class: "fast-center", children: [_jsx("div", { class: "small muted", style: { fontWeight: 500 }, children: since != null ? 'Eating window open' : 'No fast running' }), since != null && _jsx("div", { class: "fast-clock", children: clockHms(since) }), ended?.end != null && _jsxs("div", { class: "small muted", children: ["since ", when(ended.end, today)] })] }), shortOne && (_jsxs("div", { class: "banner", style: { padding: '12px' }, children: [_jsxs("div", { style: { fontWeight: 700 }, children: ["Short fast: ", hm(fastLength(shortOne))] }), _jsxs("div", { class: "small muted", children: ["It's kept in your fasts, but it doesn't count. ", last ? 'Your last counted fast is below.' : '', " Start a new fast whenever you're ready; it starts fresh."] })] })), last && lastH != null && (_jsxs("div", { class: lastMet ? 'banner good-bg' : 'alert', style: { padding: '12px' }, children: [_jsx("div", { class: "small muted", children: "Last fast" }), _jsxs("div", { style: { fontWeight: 700, fontSize: '16px' }, children: [hm(lastH), " \u00B7 ", lastMet ? 'target met' : `short of ${targetOf(last, goal)} h`] }), last.brokeWith && _jsxs("div", { class: "small muted", children: ["Broke it with: ", last.brokeWith] })] })), _jsxs("div", { children: [_jsx("div", { class: "section-label", style: { marginBottom: '6px' }, children: "Next target" }), _jsx(Presets, { value: nextTarget, onPick: setNextTarget })] }), _jsx("button", { class: "btn primary block", disabled: busy, onClick: () => start(), children: "Start fast now" }), _jsxs("div", { class: "row", style: { gap: '8px', alignItems: 'end' }, children: [_jsxs("label", { class: "field", style: { flex: 1 }, children: ["Already stopped eating? Last bite at", _jsx("input", { type: "time", value: startAt, onInput: (e) => setStartAt(e.target.value) })] }), _jsx("button", { class: "btn", disabled: busy || !startAt, onClick: () => {
                                        const at = pastTime(startAt);
                                        if (at == null)
                                            return toast('Pick a time.');
                                        setStartAt('');
                                        return start(at);
                                    }, children: "Start from then" })] }), _jsx("div", { class: "small muted", children: "Black coffee and tea don't end a fast. Anything else does." })] }), week, _jsx(Links, {})] }));
    }
    const target = targetOf(run, goal);
    const el = (now - run.start) * 24;
    const met = el >= target;
    const forgot = usual.hours != null && el > usual.hours + FORGOT_AFTER_H && !dismissed(run.start);
    const usualEnd = usualEndAfter(run.start, usual.endMin);
    return (_jsxs("div", { class: "page fast", children: [header, _jsx(StatusBar, {}), forgot && (_jsxs("div", { class: "alert stack", style: { gap: '10px' }, children: [_jsxs("b", { children: ["Still fasting after ", Math.floor(el), " h?"] }), _jsxs("p", { style: { margin: 0 }, children: ["Your fasts usually last about ", fmt(usual.hours, 0), " h.", usualEnd != null ? ` They usually end around ${timeOf(usualEnd)}.` : ''] }), usualEnd != null && usualEnd < now && (_jsxs("button", { class: "btn primary", disabled: busy, onClick: () => act(() => fastOp({ kind: 'end', start: run.start, end: usualEnd, brokeWith: BREAKERS[0], note: 'Ended later in the app (forgot to end)', target: run.target }), 'Fast saved.'), children: ["End it at ", when(usualEnd, today)] })), _jsxs("div", { class: "row", style: { gap: '8px' }, children: [_jsx("a", { class: "btn", href: run.row ? `#/fast/edit/${run.row}` : '#/fast', style: { flex: 1 }, children: "Pick the time" }), _jsx("button", { class: "btn", style: { flex: 1 }, onClick: () => { try {
                                    localStorage.setItem(DISMISS_KEY, String(run.start));
                                }
                                catch { /* ignore */ } setLongOk((n) => n + 1); }, children: "Long fast, keep going" })] })] })), !ending && clock && _jsx(DayClockCard, { model: model, now: now, onEnd: () => setEnding(true) }), !ending ? (_jsxs("div", { class: "card stack", style: { gap: '12px', alignItems: 'center' }, children: [!clock && _jsx(Ring, { hours: el, target: target }), !clock && (_jsxs("div", { class: "tiles", style: { width: '100%' }, children: [_jsxs("div", { class: "fast-box", children: [_jsx("div", { class: "small muted", children: "Started" }), _jsx("b", { children: when(run.start, today) })] }), _jsxs("div", { class: "fast-box", children: [_jsx("div", { class: "small muted", children: met ? 'Target reached' : `Target ${target} h at` }), _jsx("b", { children: when(run.start + target / 24, today) })] })] })), _jsxs("div", { style: { width: '100%' }, children: [_jsx("div", { class: "section-label", style: { marginBottom: '6px' }, children: "Target" }), _jsx(Presets, { value: target, onPick: (h) => act(() => fastOp({ kind: 'target', start: run.start, target: h }), `Target set to ${h} h.`) })] }), !clock && _jsx("button", { class: "btn primary block", disabled: busy, onClick: () => setEnding(true), children: "End fast" }), _jsxs("div", { class: "row", style: { gap: '8px', width: '100%' }, children: [_jsx("a", { class: "btn", style: { flex: 1 }, href: run.row ? `#/fast/edit/${run.row}` : '#/fast', "aria-disabled": run.row ? undefined : 'true', children: "Edit start" }), _jsx("a", { class: "btn", style: { flex: 1 }, href: "#/log", children: "Log ketones" })] }), !run.row && _jsx("div", { class: "small muted", children: navigator.onLine ? 'Saved on this phone; sending it to your sheet now.' : "Saved on this phone; it reaches your sheet when you're back online." }), _jsx("div", { class: "small muted", style: { alignSelf: 'start' }, children: "Black coffee and tea don't end a fast. Anything else does." })] })) : (_jsxs("div", { class: "card stack", style: { gap: '14px' }, children: [_jsxs("div", { children: [_jsx("h2", { style: { margin: 0 }, children: "End this fast?" }), _jsxs("p", { style: { margin: '4px 0 0' }, children: ["You have fasted ", hm(el), ", ", met ? `${hm(el - target)} past your ${target} h target.` : `${hm(target - el)} short of your ${target} h target.`] })] }), _jsxs("label", { class: "field", children: ["Ended at (leave empty for now)", _jsx("input", { type: "time", value: endAt, onInput: (e) => setEndAt(e.target.value) })] }), _jsxs("div", { children: [_jsx("div", { class: "section-label", style: { marginBottom: '6px' }, children: "Broke it with" }), _jsx("div", { class: "chips", children: BREAKERS.map((b) => _jsx("button", { class: "chip", "aria-pressed": breaker === b ? 'true' : 'false', onClick: () => setBreaker(b), children: b }, b)) })] }), _jsxs("label", { class: "field", children: ["Note (optional)", _jsx("input", { type: "text", value: note, placeholder: "e.g. felt fine, busy morning", onInput: (e) => setNote(e.target.value) })] }), _jsx("button", { class: "btn primary block", disabled: busy, onClick: () => end(run), children: "Save fast" }), _jsx("button", { class: "btn", onClick: () => setEnding(false), children: "Keep fasting" }), _jsx("div", { class: "small muted", children: "Saving fills the end in your Fasts tab and Fast start and Fast end on that day's Tracking row." })] })), !clock && _jsxs("div", { class: "card", children: [_jsx("div", { class: "section-label", children: "Markers along the way" }), fastMarkers(target).map((m) => {
                        const done = el >= m.h;
                        return (_jsxs("div", { class: "fast-marker", children: [_jsx("span", { class: `fast-dot ${done ? 'done' : ''}`, "aria-hidden": "true" }), _jsxs("b", { children: [m.h, " h"] }), _jsx("span", { children: m.text }), _jsx("span", { class: "small muted", children: done ? 'reached' : timeOf(run.start + m.h / 24) })] }, m.h));
                    }), _jsx("div", { class: "small muted", style: { marginTop: '8px' }, children: "General markers, not medical advice. Your own ketone readings show where you actually are." })] }), week, _jsx(Links, {})] }));
}
function Links() {
    return (_jsxs("div", { class: "row", style: { gap: '8px', flexWrap: 'wrap' }, children: [_jsx("a", { class: "btn", style: { flex: 1 }, href: "#/fast/days", children: "Your days" }), _jsx("a", { class: "btn", style: { flex: 1 }, href: "#/fast/history", children: "All fasts" }), _jsx("a", { class: "btn", style: { flex: 1 }, href: "#/fast/add", children: "Add a past fast" })] }));
}
function Presets({ value, onPick }) {
    const list = TARGET_PRESETS.includes(value) ? TARGET_PRESETS : [...TARGET_PRESETS, value].sort((a, b) => a - b);
    return (_jsx("div", { class: "seg wide", role: "group", "aria-label": "Target hours", children: list.map((h) => _jsxs("button", { "aria-pressed": value === h ? 'true' : 'false', onClick: () => onPick(h), children: [h, " h"] }, h)) }));
}
/** Progress ring towards the target, with marks at 12 and 16 h. */
function Ring({ hours, target }) {
    const r = 100;
    const C = 2 * Math.PI * r;
    const frac = Math.min(hours / target, 1);
    const over = hours > target ? Math.min((hours - target) / target, 1) : 0;
    const met = hours >= target;
    const marks = [12, 16, 24, 36].filter((h) => h < target).map((h) => {
        const a = (h / target) * 2 * Math.PI - Math.PI / 2;
        return { h, x: 120 + r * Math.cos(a), y: 120 + r * Math.sin(a), lx: 120 + 124 * Math.cos(a), ly: 120 + 124 * Math.sin(a) };
    });
    return (_jsxs("div", { class: "fast-ring", children: [_jsxs("svg", { viewBox: "-14 -14 268 268", role: "img", "aria-label": `${hm(hours)} of a ${target} hour target`, children: [_jsx("circle", { cx: "120", cy: "120", r: r, fill: "none", stroke: "var(--grid)", "stroke-width": "16" }), _jsx("circle", { cx: "120", cy: "120", r: r, fill: "none", stroke: met ? 'var(--good)' : 'var(--accent)', "stroke-width": "16", "stroke-linecap": "round", "stroke-dasharray": `${frac * C} ${C}`, transform: "rotate(-90 120 120)" }), over > 0 && _jsx("circle", { cx: "120", cy: "120", r: r, fill: "none", stroke: "var(--ink)", "stroke-opacity": "0.45", "stroke-width": "16", "stroke-linecap": "round", "stroke-dasharray": `${over * C} ${C}`, transform: "rotate(-90 120 120)" }), marks.map((m) => (_jsxs("g", { children: [_jsx("circle", { cx: m.x, cy: m.y, r: "5", fill: "var(--card)", stroke: "var(--muted)", "stroke-width": "2" }), _jsx("text", { x: m.lx, y: m.ly, "text-anchor": "middle", "dominant-baseline": "middle", "font-size": "11", "font-weight": "600", fill: "var(--muted)", children: m.h })] }, m.h)))] }), _jsxs("div", { class: "fast-ring-center", children: [_jsx("div", { class: "small muted", style: { fontWeight: 500 }, children: "Fasting" }), _jsx("div", { class: "fast-clock", children: clockHms(hours) }), _jsx("div", { class: met ? 'good' : '', style: { fontSize: '13px', fontWeight: 600, color: met ? undefined : 'var(--accent)' }, children: met ? `Target met · +${hm(hours - target)}` : `${hm(target - hours)} to go · ${Math.floor(frac * 100)}%` })] })] }));
}
/** The last seven days, each a dot with that day's fast hours. */
function WeekDots({ model, goal }) {
    const today = todayIso();
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const label = (d) => (d === today ? 'Today' : formatWithDay(d).slice(0, 2));
    return (_jsxs("a", { class: "card", href: "#/fast/history", style: { color: 'inherit' }, children: [_jsxs("div", { class: "between", children: [_jsx("span", { class: "section-label", children: "Last 7 days" }), _jsx("span", { class: "small", style: { color: 'var(--accent)', fontWeight: 600 }, children: "All fasts" })] }), _jsx("div", { class: "fast-week", children: days.map((d) => {
                    const h = model.fastDaily.get(d);
                    const hit = h != null && h >= goal;
                    return (_jsxs("div", { children: [_jsx("span", { class: "small muted", children: label(d) }), _jsx("span", { class: `fast-day ${hit ? 'hit' : h != null ? 'short' : ''}`, children: h != null ? Math.round(h) : '–' })] }, d));
                }) })] }));
}
// ---------- Today card ----------
/** The running fast (or the eating window) on Today, ticking every second. */
export function FastTodayCard({ model, note }) {
    const now = useTick();
    const goal = model.settings.fastGoalHours;
    const run = runningFast(model.fasts);
    if (!run) {
        const last = lastCounted(model.fasts);
        const ended = lastEnded(model.fasts);
        return (_jsxs("a", { class: "card today-fast", href: "#/fast", children: [_jsxs("div", { children: [_jsx("div", { class: "small muted", style: { fontWeight: 500 }, children: ended?.end != null ? 'Eating window open' : 'Fasting' }), _jsx("div", { style: { fontWeight: 700, fontSize: '20px' }, children: ended?.end != null ? hm((now - ended.end) * 24) : 'No fast running' }), last && _jsxs("div", { class: "small muted", children: ["Last fast ", hm(fastLength(last)), ended?.short ? `, then a short one of ${hm(fastLength(ended))}` : ''] }), note && _jsx("div", { class: "small muted", children: note })] }), _jsx("span", { class: "btn primary", children: "Start fast" })] }));
    }
    const target = run.target ?? goal;
    const el = (now - run.start) * 24;
    const met = el >= target;
    return (_jsxs("a", { class: "card today-fast", href: "#/fast", style: { display: 'block' }, children: [_jsxs("div", { class: "between", children: [_jsxs("span", { class: "small muted", style: { fontWeight: 500 }, children: ["Fasting since ", when(run.start)] }), _jsx("span", { class: `small ${met ? 'good' : 'muted'}`, style: { fontWeight: 600 }, children: met ? 'Target met' : `${hm(target - el)} to go` })] }), _jsx("div", { class: "fast-clock", style: { fontSize: '30px' }, children: clockHms(el) }), _jsx("div", { class: "bar", role: "img", "aria-label": `${Math.floor(Math.min(el / target, 1) * 100)}% of ${target} hours`, children: _jsx("div", { class: met ? 'met' : '', style: { width: `${Math.min(el / target, 1) * 100}%` } }) }), note && _jsx("div", { class: "small muted", style: { marginTop: '6px' }, children: note })] }));
}
/** Side menu on wide screens: the fast in three lines. */
export function MiniFast({ model }) {
    const now = useTick();
    const run = runningFast(model.fasts);
    if (!run) {
        const last = lastEnded(model.fasts);
        return (_jsxs("a", { class: "rn-box", href: "#/fast", style: { color: 'inherit', display: 'block' }, children: [_jsxs("div", { class: "between small muted", style: { fontWeight: 600 }, children: [_jsx("span", { children: last?.end != null ? 'Eating window' : 'Fasting' }), _jsx("span", { children: "Start fast \u203A" })] }), _jsx("div", { style: { fontWeight: 700, fontSize: '18px' }, children: last?.end != null ? hm((now - last.end) * 24) : 'No fast running' })] }));
    }
    const target = run.target ?? model.settings.fastGoalHours;
    const el = (now - run.start) * 24;
    const met = el >= target;
    return (_jsxs("a", { class: "rn-box today-fast", href: "#/fast", style: { color: 'inherit', display: 'block' }, children: [_jsxs("div", { class: "between small muted", style: { fontWeight: 600 }, children: [_jsx("span", { children: "Fasting" }), _jsx("span", { class: met ? 'good' : '', children: met ? 'Target met' : `${hm(target - el)} to go` })] }), _jsx("div", { class: "fast-clock", style: { fontSize: '22px' }, children: clockHms(el) }), _jsx("div", { class: "bar", children: _jsx("div", { class: met ? 'met' : '', style: { width: `${Math.min(el / target, 1) * 100}%` } }) })] }));
}
// ---------- history ----------
const RANGES = [
    { key: '30', label: '30 days', days: 30 },
    { key: '90', label: '90 days', days: 90 },
    { key: '365', label: 'Year', days: 365 },
    { key: 'all', label: 'All', days: 0 },
];
function FastHistory({ model }) {
    const today = todayIso();
    const goal = model.settings.fastGoalHours;
    const [range, setRange] = useState('30');
    const [shown, setShown] = useState(30);
    const r = RANGES.find((x) => x.key === range);
    const from = r.days ? addDays(today, -r.days + 1) : '0000-00-00';
    const done = model.fasts.filter((f) => counts(f) && dateOf(f.end) >= from);
    const shorts = model.fasts.filter((f) => f.short && !f.leaveOut && dateOf(f.end) >= from).length;
    const lengths = done.map((f) => fastLength(f));
    const avg = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : null;
    const hit = done.filter((f) => fastLength(f) >= targetOf(f, goal)).length;
    const streak = fastStreak(model.fastDaily, goal, today, model.settings.fastMissesPerWeek);
    const longest = lengths.length ? Math.max(...lengths) : null;
    // Bars: one per fast in range (or per week for long ranges), height = hours, capped at 30.
    const weekly = done.length > 120;
    const bars = weekly ? weeklyBars(done, goal) : done.map((f) => ({ key: String(f.start), h: fastLength(f), hit: fastLength(f) >= targetOf(f, goal) }));
    const W = 326;
    const H = 140;
    const max = 30;
    const slot = W / Math.max(bars.length, 1);
    const y = (h) => 145 - (Math.min(h, max) / max) * H;
    const list = [...model.fasts].reverse().slice(0, shown);
    return (_jsxs("div", { class: "page fast", children: [_jsxs("div", { class: "row", style: { gap: '8px', alignItems: 'center' }, children: [_jsx("a", { class: "btn", href: "#/fast", "aria-label": "Back to Fast", children: "\u2039" }), _jsx("h1", { style: { flex: 1 }, children: "All fasts" }), _jsx("a", { class: "btn primary", href: "#/fast/add", children: "Add a past fast" })] }), _jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Streak at target", value: `${streak.current} days`, sub: `${model.settings.fastMissesPerWeek} miss${model.settings.fastMissesPerWeek === 1 ? '' : 'es'} a week allowed · best ${streak.best}` }), _jsx(Tile, { label: `Average, ${r.label.toLowerCase()}`, value: fmt(avg, 1, 'h'), sub: `${hit} of ${done.length} met target`, subClass: hit ? 'good' : '' }), _jsx(Tile, { label: "Longest", value: longest != null ? hm(longest) : '–', sub: r.label }), _jsx(Tile, { label: "Target", value: `${goal} h`, sub: _jsx("a", { href: "#/setup", children: "Change in Settings" }) })] }), _jsxs("div", { class: "card", children: [_jsx("div", { class: "seg wide", role: "group", "aria-label": "Range", children: RANGES.map((x) => _jsx("button", { "aria-pressed": range === x.key ? 'true' : 'false', onClick: () => setRange(x.key), children: x.label }, x.key)) }), _jsxs("svg", { viewBox: `0 0 ${W} 150`, role: "img", "aria-label": `Fast lengths, ${r.label}, against your ${goal} hour target`, style: { width: '100%', marginTop: '12px', display: 'block' }, children: [bars.map((b, i) => (_jsx("rect", { x: i * slot + 0.5, y: y(b.h), width: Math.max(1, slot - (slot > 4 ? 2 : 0.5)), height: 145 - y(b.h), rx: slot > 6 ? 2 : 0, fill: b.hit ? 'var(--good)' : 'var(--accent-faint)' }, b.key))), _jsx("line", { x1: "0", x2: W, y1: y(goal), y2: y(goal), stroke: "var(--goal)", "stroke-width": "1.5", "stroke-dasharray": "5 4" }), _jsxs("text", { x: W - 2, y: y(goal) - 5, "text-anchor": "end", "font-size": "11", fill: "var(--warn-ink)", children: [goal, " h target"] })] }), _jsxs("div", { class: "small muted", style: { marginTop: '6px' }, children: [weekly ? 'Average fast each week. ' : 'One bar per fast. ', "Green met the target. Bars stop at 30 h.", shorts ? ` ${shorts} short fast${shorts === 1 ? '' : 's'} (under ${model.settings.fastShortHours} h) left out.` : '', " A fast over 24 h is split across days for daily figures: counting back from when it ended, each day gets up to 24 h."] })] }), _jsxs("div", { class: "card", style: { padding: '4px 16px' }, children: [list.map((f) => _jsx(FastRow, { f: f, goal: goal }, `${f.row}-${f.start}`)), model.fasts.length > shown && _jsx("button", { class: "btn", style: { margin: '12px 0', width: '100%' }, onClick: () => setShown(shown + 60), children: "Show more" }), !model.fasts.length && _jsx("p", { class: "muted", children: "No fasts yet. Start one on the Fast tab, or add a past one." })] })] }));
}
function weeklyBars(done, goal) {
    const by = new Map();
    for (const f of done) {
        const w = weekStart(dateOf(f.end));
        by.set(w, [...(by.get(w) ?? []), fastLength(f)]);
    }
    return [...by.entries()].sort().map(([w, hs]) => {
        const h = hs.reduce((a, b) => a + b, 0) / hs.length;
        return { key: w, h, hit: h >= goal };
    });
}
function FastRow({ f, goal }) {
    const h = fastLength(f);
    const t = targetOf(f, goal);
    const running = f.end == null;
    const tags = [
        running ? 'running' : '',
        f.leaveOut ? 'left out' : f.short ? 'short · not counted' : '',
        f.check ? `check: ${f.check.toLowerCase()}` : '',
        h > 24 && !running ? splitText(f) : '',
        /edited/i.test(f.source) ? 'edited' : /added/i.test(f.source) ? 'added later' : '',
    ].filter(Boolean);
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { style: { fontWeight: 600 }, children: formatWithDay(dateOf(f.end ?? f.start)) }), _jsx("span", { style: { fontWeight: f.short ? 500 : 700, textAlign: 'right', color: f.leaveOut || f.short ? 'var(--muted)' : !running && h >= t ? 'var(--good)' : undefined }, children: hm(h) }), _jsxs("span", { class: "small muted", children: [timeOf(f.start), dateOf(f.start) !== dateOf(f.end ?? f.start) ? ` ${formatWithDay(dateOf(f.start)).slice(0, 3)}` : '', " \u2192 ", f.end != null ? timeOf(f.end) : 'now', f.brokeWith ? ` · ${f.brokeWith.toLowerCase()}` : ''] }), _jsx("span", { class: "small", style: { textAlign: 'right', color: f.check ? 'var(--warn-ink)' : 'var(--muted)' }, children: tags.join(' · ') })] }));
    const cls = `fast-row${f.short ? ' short' : ''}`;
    return f.row ? _jsx("a", { class: cls, href: `#/fast/edit/${f.row}`, children: body }) : _jsx("div", { class: cls, children: body });
}
function splitText(f) {
    const parts = [];
    let rest = fastLength(f);
    let d = dateOf(f.end);
    while (rest > 0.01) {
        const take = Math.min(24, rest);
        parts.unshift(`${formatWithDay(d).slice(0, 3)} ${Math.round(take)} h`);
        rest -= take;
        d = addDays(d, -1);
    }
    return parts.join(', ');
}
// ---------- edit or add ----------
function FastEdit({ model, row }) {
    const { saveFast, toast } = useApp();
    const old = row ? model.fasts.find((f) => f.row === row) : undefined;
    const goal = model.settings.fastGoalHours;
    const today = todayIso();
    const startDefault = old?.start ?? serialFrom(addDays(today, -1), '19:00');
    const endDefault = old ? old.end : serialFrom(today, '13:00');
    const [sd, setSd] = useState(dateOf(startDefault));
    const [st, setSt] = useState(timeOf(startDefault));
    const [ed, setEd] = useState(endDefault != null ? dateOf(endDefault) : '');
    const [et, setEt] = useState(endDefault != null ? timeOf(endDefault) : '');
    const [target, setTarget] = useState(String(old?.target ?? ''));
    const [brokeWith, setBrokeWith] = useState(old?.brokeWith || (old?.end == null && old ? '' : BREAKERS[0]));
    const [note, setNote] = useState(old?.note ?? '');
    const [countAnyway, setCountAnyway] = useState(old?.countAnyway ?? false);
    const [saving, setSaving] = useState(false);
    if (row && !old) {
        return (_jsxs("div", { class: "page fast", children: [_jsx("h1", { children: "Fix a fast" }), _jsxs("div", { class: "card muted", children: ["That fast isn't in your Fasts tab any more. ", _jsx("a", { href: "#/fast/history", children: "Back to all fasts" })] })] }));
    }
    const start = serialFrom(sd, st);
    const end = ed || et ? serialFrom(ed, et) : null;
    const running = !!old && old.end == null && !ed && !et;
    const ok = start != null && (running || (end != null && end > start)) && (end == null || end <= nowSerial() + 1 / 1440);
    const tNum = Number(target);
    const t = target && Number.isFinite(tNum) && tNum > 0 ? tNum : null;
    const hours = ok && end != null && start != null ? (end - start) * 24 : null;
    const met = hours != null && hours >= (t ?? goal);
    const shortH = model.settings.fastShortHours;
    const isShort = hours != null && hours < shortH;
    const save = async (leaveOut = old?.leaveOut ?? false) => {
        if (!ok || start == null)
            return;
        setSaving(true);
        try {
            const source = old ? (old.source && !/edited/i.test(old.source) ? `${old.source}, edited` : old.source || 'Edited') : 'Added';
            await saveFast({ start, end: running ? null : end, target: t, brokeWith: running ? '' : brokeWith, note: note.trim(), source, check: old?.check ?? '', leaveOut, countAnyway: isShort && countAnyway }, old);
            toast(leaveOut && !old?.leaveOut ? 'Fast left out. Its row is kept.' : old ? 'Fast updated.' : 'Fast added.');
            location.hash = '#/fast/history';
        }
        catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save.');
        }
        finally {
            setSaving(false);
        }
    };
    const input = (label, type, value, set) => (_jsxs("label", { class: "field", children: [label, _jsx("input", { type: type, value: value, onInput: (e) => set(e.target.value) })] }));
    return (_jsxs("div", { class: "page fast", children: [_jsxs("div", { class: "row", style: { gap: '8px', alignItems: 'center' }, children: [_jsx("a", { class: "btn", href: "#/fast/history", "aria-label": "Back to all fasts", children: "\u2039" }), _jsx("h1", { children: old ? 'Fix a fast' : 'Add a past fast' })] }), old?.check && _jsxs("div", { class: "alert", children: [_jsx("b", { children: "Marked to check:" }), " ", _jsxs("p", { children: [old.check, ". Fix the times, or leave it out if it wasn't a real fast."] })] }), _jsxs("div", { class: "card stack", style: { gap: '14px' }, children: [_jsx("div", { class: "section-label", children: "Started (last bite)" }), _jsxs("div", { class: "form-grid", children: [input('Date', 'date', sd, setSd), input('Time', 'time', st, setSt)] }), _jsxs("div", { class: "section-label", children: ["Ended (first food or milky drink)", old && old.end == null ? ', leave empty while it runs' : ''] }), _jsxs("div", { class: "form-grid", children: [input('Date', 'date', ed, setEd), input('Time', 'time', et, setEt)] }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Broke it with", _jsxs("select", { value: brokeWith, onChange: (e) => setBrokeWith(e.target.value), children: [_jsx("option", { value: "", children: "Not recorded" }), BREAKERS.map((b) => _jsx("option", { value: b, children: b }, b))] })] }), input(`Target (h), empty = ${goal}`, 'number', target, setTarget)] }), input('Note', 'text', note, setNote), _jsxs("div", { class: !ok ? 'alert' : met ? 'banner good-bg' : 'banner', style: { padding: '12px' }, children: [_jsx("div", { class: "small muted", children: "Works out as" }), _jsx("div", { style: { fontWeight: 700, fontSize: '18px' }, children: !ok ? 'Check the dates: the end must be after the start and not in the future.' : running ? 'Still running' : `${hm(hours)} · ${met ? 'target met' : `${fmt((t ?? goal) - hours, 1)} h short`}` }), ok && end != null && isShort && !countAnyway ? _jsxs("div", { class: "small muted", children: ["A short fast (under ", shortH, " h): kept, but not counted in daily hours, streaks, averages or Tracking."] })
                                : ok && end != null && _jsxs("div", { class: "small muted", children: ["Counts on ", formatWithDay(dateOf(end)), hours > 24 ? `, split across days: ${splitText({ start: start, end })}` : ', the day it ended', "."] })] }), isShort && (_jsxs("label", { class: "row", style: { gap: '8px', alignItems: 'center' }, children: [_jsx("input", { type: "checkbox", checked: countAnyway, onChange: (e) => setCountAnyway(e.target.checked) }), "Count it as a normal fast anyway"] })), _jsx("button", { class: "btn primary block", disabled: !ok || saving, onClick: () => save(), children: saving ? 'Saving…' : old ? 'Save changes' : 'Add fast' }), old && (_jsx("button", { class: "btn", disabled: saving, style: { color: old.leaveOut ? undefined : 'var(--bad)' }, onClick: () => save(!old.leaveOut), children: old.leaveOut ? 'Count this fast again' : 'Not a real fast, leave it out' })), _jsx("div", { class: "small muted", children: "Edits are marked in the Fasts tab. Leaving a fast out keeps its row; it just stops counting in Trends, Findings and streaks." })] })] }));
}
