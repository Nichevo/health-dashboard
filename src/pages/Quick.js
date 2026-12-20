import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { nowSerial, runningFast, timeOf } from '../data/fasts';
import { strengthLevels } from '../calc/exerciseModel';
import { BUILT_IN } from '../calc/exercises';
import { CheckInForm } from './CheckIn';
import { keyOf } from '../data/drinks';
/** Adds your usual glass of water or coffee straight away, with an Undo. */
function QuickDrink({ model, name }) {
    const { drink, toast } = useApp();
    const b = model.settings.drinks.buttons.find((x) => keyOf(x.name) === keyOf(name)) ?? { name, ml: name === 'Coffee' ? 500 : 300 };
    const [state, setState] = useState('saving');
    const sent = useRef(null);
    useEffect(() => {
        if (sent.current)
            return;
        const d = new Date();
        const one = { date: todayIso(), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, name: b.name, ml: b.ml };
        sent.current = one;
        drink({ kind: 'add', drink: one }).then(() => setState('done')).catch((e) => toast(e instanceof Error ? e.message : String(e)));
    }, []);
    const undo = async () => {
        if (!sent.current)
            return;
        await drink({ kind: 'remove', drink: sent.current });
        setState('undone');
    };
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsxs("div", { style: { fontSize: '22px', fontWeight: 700 }, children: [b.name, ", ", b.ml, " ml"] }), state === 'saving' && _jsx("div", { class: "muted", children: "Saving\u2026" }), state === 'done' && _jsxs(_Fragment, { children: [_jsxs("div", { class: "good", style: { fontWeight: 600 }, children: ["Added at ", sent.current?.time, "."] }), _jsxs("div", { class: "grid2", children: [_jsx("button", { class: "btn", type: "button", onClick: undo, children: "Undo" }), _jsx("a", { class: "btn primary", href: "#/track", children: "Open Track" })] })] }), state === 'undone' && _jsxs(_Fragment, { children: [_jsx("div", { class: "muted", children: "Taken off again." }), _jsx("a", { class: "btn block", href: "#/today", children: "Go to Today" })] })] }));
}
// Quick add, opened from the home-screen shortcuts (long-press the app icon):
// #/quick/fast-start, #/quick/fast-end, #/quick/strength, #/quick/meal, #/quick/checkin[/part],
// #/quick/water, #/quick/coffee.
const WAIT_S = 4;
const isPart = (p) => p === 'morning' || p === 'mid_morning' || p === 'midday' || p === 'evening';
/** Start or end a fast after a short countdown, so a mistaken tap can be cancelled. */
function QuickFast({ model, end }) {
    const { fastOp, toast } = useApp();
    const run = runningFast(model.fasts);
    const [left, setLeft] = useState(WAIT_S);
    const [state, setState] = useState('wait');
    const at = useRef(nowSerial());
    const nothing = end ? !run : !!run;
    useEffect(() => {
        if (state !== 'wait' || nothing)
            return;
        if (left <= 0) {
            setState('saving');
            const op = end && run
                ? { kind: 'end', start: run.start, end: at.current, brokeWith: 'Food', note: '', target: run.target }
                : { kind: 'start', start: at.current, target: null };
            fastOp(op).then(() => setState('done')).catch((e) => { toast(e instanceof Error ? e.message : String(e)); setState('cancelled'); });
            return;
        }
        const id = setTimeout(() => setLeft(left - 1), 1000);
        return () => clearTimeout(id);
    }, [left, state, nothing]);
    if (nothing) {
        return _jsxs("div", { class: "card stack", children: [_jsx("b", { children: end ? 'No fast is running.' : 'A fast is already running.' }), _jsx("a", { class: "btn primary block", href: "#/fast", children: "Open Fast" })] });
    }
    const hours = end && run ? (at.current - run.start) * 24 : null;
    const title = end ? `End fast at ${timeOf(at.current)}` : `Start fast at ${timeOf(at.current)}`;
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsx("div", { style: { fontSize: '22px', fontWeight: 700 }, children: title }), hours != null && _jsxs("div", { class: "muted", children: [Math.floor(hours), " h ", String(Math.round((hours % 1) * 60)).padStart(2, '0'), " m fasted"] }), state === 'wait' && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "muted", children: ["Saving in ", left, "\u2026"] }), _jsxs("div", { class: "grid2", children: [_jsx("button", { class: "btn", type: "button", onClick: () => setState('cancelled'), children: "Cancel" }), _jsx("button", { class: "btn primary", type: "button", onClick: () => setLeft(0), children: "Save now" })] })] })), state === 'saving' && _jsx("div", { class: "muted", children: "Saving\u2026" }), state === 'done' && _jsxs(_Fragment, { children: [_jsx("div", { class: "good", style: { fontWeight: 600 }, children: "Saved." }), _jsx("a", { class: "btn primary block", href: "#/fast", children: "Open Fast" })] }), state === 'cancelled' && _jsxs(_Fragment, { children: [_jsx("div", { class: "muted", children: "Not saved." }), _jsx("a", { class: "btn block", href: "#/today", children: "Go to Today" })] })] }));
}
function QuickStrength({ model }) {
    const { saveLog, toast } = useApp();
    const today = todayIso();
    const rows = strengthLevels(model.exercise, today).filter((r) => BUILT_IN.includes(r.key));
    const [vals, setVals] = useState(() => Object.fromEntries(rows.map((r) => [r.key, r.actual ?? 0])));
    const [busy, setBusy] = useState(false);
    const step = (unit) => (unit === 'min' ? 0.25 : 5);
    const save = async () => {
        setBusy(true);
        try {
            const exercises = Object.fromEntries(rows.filter((r) => (vals[r.key] ?? 0) !== (r.actual ?? 0)).map((r) => [r.key, String(vals[r.key])]));
            const targets = Object.fromEntries(rows.filter((r) => r.key in exercises && r.target != null).map((r) => [r.key, r.target]));
            const r = await saveLog({ date: today, fields: {}, exercises, supps: {}, targets });
            toast(r.queued ? 'Saved on this device; it goes to your sheet when you are back online' : 'Strength saved');
            location.hash = '#/today';
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsx("b", { style: { fontSize: '18px' }, children: "Strength, today" }), rows.map((r) => {
                const v = vals[r.key] ?? 0;
                const s = step(r.unit);
                return (_jsxs("div", { class: "quick-row", children: [_jsxs("div", { style: { flex: 1 }, children: [_jsxs("div", { style: { fontWeight: 600 }, children: [r.label, r.unit === 'min' ? ' (min)' : ''] }), _jsx("div", { class: "small muted", children: r.target != null ? `level ${r.target}` : 'no target' })] }), _jsx("button", { class: "btn", type: "button", "aria-label": `Less ${r.label}`, onClick: () => setVals({ ...vals, [r.key]: Math.max(0, +(v - s).toFixed(2)) }), children: "\u2212" }), _jsx("div", { class: "quick-val", children: v }), _jsx("button", { class: "btn", type: "button", "aria-label": `More ${r.label}`, onClick: () => setVals({ ...vals, [r.key]: +(v + s).toFixed(2) }), children: "+" })] }, r.key));
            }), _jsx("div", { class: "small muted", children: "Starts from what you've logged today, so a second set adds on." }), _jsx("button", { class: "btn primary block", type: "button", disabled: busy, onClick: save, children: busy ? 'Saving…' : 'Save' })] }));
}
function speechApi() {
    const w = window;
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
function QuickMeal({ model }) {
    const { saveLog, fastOp, toast } = useApp();
    const today = todayIso();
    const run = runningFast(model.fasts);
    const [note, setNote] = useState('');
    const [time, setTime] = useState(timeOf(nowSerial()));
    const [endsFast, setEndsFast] = useState(!!run);
    const [listening, setListening] = useState(false);
    const [busy, setBusy] = useState(false);
    const rec = useRef(null);
    const Speech = speechApi();
    const talk = () => {
        if (!Speech)
            return;
        if (listening) {
            rec.current?.stop();
            return;
        }
        const r = new Speech();
        r.lang = navigator.language || 'en-NZ';
        r.interimResults = true;
        r.continuous = false;
        const before = note ? `${note.trim()} ` : '';
        r.onresult = (e) => setNote(before + Array.from(e.results).map((x) => x[0].transcript).join(' '));
        r.onend = () => setListening(false);
        r.onerror = () => setListening(false);
        rec.current = r;
        setListening(true);
        r.start();
    };
    const save = async () => {
        if (!note.trim() && !endsFast)
            return toast('Add a note first.');
        setBusy(true);
        try {
            if (note.trim()) {
                const old = String(model.byDate.get(today)?.f.mealNote ?? '').trim();
                const text = `${time} ${note.trim()}`;
                await saveLog({ date: today, fields: { mealNote: old ? `${old}; ${text}` : text }, exercises: {}, supps: {} });
            }
            if (endsFast && run) {
                const [h, m] = time.split(':').map(Number);
                const end = Math.floor(nowSerial()) + (h * 60 + m) / 1440;
                if (end > run.start)
                    await fastOp({ kind: 'end', start: run.start, end, brokeWith: 'Food', note: '', target: run.target });
            }
            toast('Meal saved');
            location.hash = '#/today';
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsx("b", { style: { fontSize: '18px' }, children: "Meal note" }), Speech && _jsx("button", { class: `btn block${listening ? ' primary' : ''}`, type: "button", onClick: talk, children: listening ? 'Listening… tap to stop' : 'Say it' }), _jsxs("label", { class: "field", children: ["What you ate", _jsx("textarea", { rows: 3, value: note, onInput: (e) => setNote(e.target.value), placeholder: "e.g. two eggs, bacon, half an avocado" })] }), _jsxs("div", { class: "grid2", children: [_jsxs("label", { class: "field", children: ["Time", _jsx("input", { type: "time", value: time, onInput: (e) => setTime(e.target.value) })] }), run && _jsxs("label", { class: "row", style: { alignItems: 'center', gap: '8px', paddingTop: '18px' }, children: [_jsx("input", { type: "checkbox", checked: endsFast, onChange: (e) => setEndsFast(e.target.checked), style: { width: '22px', height: '22px' } }), "Ends my fast"] })] }), _jsxs("div", { class: "small muted", children: ["Saved to today's Meal note in Tracking, with the time in front.", Speech ? ' Voice uses your phone\'s speech-to-text.' : ''] }), _jsx("button", { class: "btn primary block", type: "button", disabled: busy, onClick: save, children: busy ? 'Saving…' : 'Save' })] }));
}
export function QuickPage({ sub, arg }) {
    const { model } = useApp();
    return (_jsxs("div", { class: "page", children: [_jsx("h1", { children: "Quick add" }), !model ? _jsx("div", { class: "card muted", children: "Loading your sheet\u2026" })
                : sub === 'fast-start' ? _jsx(QuickFast, { model: model, end: false })
                    : sub === 'fast-end' ? _jsx(QuickFast, { model: model, end: true })
                        : sub === 'strength' ? _jsx(QuickStrength, { model: model })
                            : sub === 'meal' ? _jsx(QuickMeal, { model: model })
                                : sub === 'water' ? _jsx(QuickDrink, { model: model, name: "Water" })
                                    : sub === 'coffee' ? _jsx(QuickDrink, { model: model, name: "Coffee" })
                                        : sub === 'checkin' ? _jsx("div", { class: "card", children: _jsx(CheckInForm, { model: model, date: todayIso(), part: isPart(arg) ? arg : undefined, onSaved: () => { location.hash = '#/today'; } }) })
                                            : (_jsxs("div", { class: "card stack", children: [_jsx("a", { class: "btn block", href: "#/quick/fast-start", children: "Start fast" }), _jsx("a", { class: "btn block", href: "#/quick/fast-end", children: "End fast" }), _jsx("a", { class: "btn block", href: "#/quick/strength", children: "Log strength" }), _jsx("a", { class: "btn block", href: "#/quick/meal", children: "Meal note" }), _jsx("a", { class: "btn block", href: "#/quick/checkin", children: "Check-in" }), _jsx("a", { class: "btn block", href: "#/quick/water", children: "Add water" }), _jsx("a", { class: "btn block", href: "#/quick/coffee", children: "Add coffee" }), _jsx("div", { class: "small muted", children: "Tip: long-press the app icon on your home screen for these." })] }))] }));
}
