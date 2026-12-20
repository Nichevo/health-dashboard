import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { dueOn } from '../calc/supplements';
import { addDays, formatWithDay, todayIso, isIsoDate } from '../data/dates';
import { TRACKING_FIELDS } from '../data/fields';
import { StatusBar } from '../ui/StatusBar';
import { LifeEventsCard } from './LifeEvents';
import { FastTodayCard } from './Fast';
import { DrinksCard } from './DrinksCard';
const str = (v) => (v == null ? '' : String(v));
function Field({ label, value, onInput, mode = 'decimal', type = 'text', placeholder, wide }) {
    return (_jsxs("label", { class: "field", style: wide ? { gridColumn: '1 / -1' } : undefined, children: [label, _jsx("input", { type: type, inputMode: mode, value: value, placeholder: placeholder, onInput: (e) => onInput(e.target.value) })] }));
}
/** The daily entry form. Used as a page and beside Today on wide screens. */
export function LogForm({ date, compact }) {
    const { model, saveLog, toast } = useApp();
    const existing = model?.byDate.get(date);
    const initial = useMemo(() => {
        const fields = {};
        for (const f of TRACKING_FIELDS)
            if (f.loggable)
                fields[f.key] = str(existing?.f[f.key]);
        const exercises = {};
        for (const e of model?.cols.exercises ?? [])
            exercises[e.def.key] = str(existing?.ex[e.def.key]?.actual);
        const supps = {};
        for (const c of model?.cols.supplements ?? [])
            supps[c.name] = existing?.supps[c.name] ?? false;
        return { fields, exercises, supps };
    }, [existing, model]);
    const [form, setForm] = useState(initial);
    const [saving, setSaving] = useState(false);
    useEffect(() => setForm(initial), [initial]);
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const setF = (k) => (v) => setForm({ ...form, fields: { ...form.fields, [k]: v } });
    const setE = (k) => (v) => setForm({ ...form, exercises: { ...form.exercises, [k]: v } });
    const toggle = (name) => setForm({ ...form, supps: { ...form.supps, [name]: !form.supps[name] } });
    const supplements = model.cols.supplements;
    // Due that day from the Plan and your Supplement list (Taking only), not the old row-2 tags.
    const dueCols = new Set((model.supps?.items ?? []).filter((i) => i.column && dueOn(i, date).state === 'due').map((i) => i.column.name));
    const daily = supplements.filter((c) => dueCols.has(c.name));
    const lastTarget = (key) => {
        if (date === todayIso())
            return model.exercise.levels.get(key)?.level ?? null;
        for (let i = model.days.length - 1; i >= 0; i--) {
            const t = model.days[i].ex[key]?.target;
            if (t != null && model.days[i].date <= date)
                return t;
        }
        return null;
    };
    const save = async () => {
        setSaving(true);
        try {
            const targets = date === todayIso() ? Object.fromEntries(Object.entries(form.exercises).filter(([, v]) => v.trim() !== '').map(([k]) => [k, model.exercise.levels.get(k)?.level]).filter(([, v]) => v != null)) : undefined;
            const entry = { date, ...form, targets };
            const { plan, queued } = await saveLog(entry);
            const skipped = plan.skipped.length ? ` Skipped: ${plan.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}.` : '';
            toast(queued ? `Saved on this device; will sync when online.${skipped}` : plan.cells.length ? `Saved ${plan.cells.length} ${plan.cells.length === 1 ? 'value' : 'values'} to your sheet.${skipped}` : `Nothing new to save.${skipped}`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setSaving(false);
        }
    };
    const f = form.fields;
    return (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "Morning" }), _jsxs("div", { class: "form-grid", children: [_jsx(Field, { label: "Weight (kg)", value: f.weight, onInput: setF('weight') }), _jsx(Field, { label: "Ketosis level", value: f.ketosis, onInput: setF('ketosis') }), _jsx(Field, { label: "Ketosis (ppm)", value: f.ketosisPpm, onInput: setF('ketosisPpm') })] }), _jsx("div", { class: "small muted", children: "Blood pressure, morning (before coffee, average of two)" }), _jsxs("div", { class: "form-grid three", children: [_jsx(Field, { label: "Sys", mode: "numeric", value: f.bpAmSys, onInput: setF('bpAmSys') }), _jsx(Field, { label: "Dia", mode: "numeric", value: f.bpAmDia, onInput: setF('bpAmDia') }), _jsx(Field, { label: "Pulse", mode: "numeric", value: f.bpAmPulse, onInput: setF('bpAmPulse') })] }), !compact && (_jsxs(_Fragment, { children: [_jsx("div", { class: "small muted", children: "Blood pressure, evening (before bed)" }), _jsxs("div", { class: "form-grid three", children: [_jsx(Field, { label: "Sys", mode: "numeric", value: f.bpPmSys, onInput: setF('bpPmSys') }), _jsx(Field, { label: "Dia", mode: "numeric", value: f.bpPmDia, onInput: setF('bpPmDia') }), _jsx(Field, { label: "Pulse", mode: "numeric", value: f.bpPmPulse, onInput: setF('bpPmPulse') })] })] }))] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "Fasting (counts on the day it ended)" }), _jsxs("div", { class: "form-grid", children: [_jsx(Field, { label: "Last meal", type: "time", value: f.fastStart, onInput: setF('fastStart') }), _jsx(Field, { label: "Broke fast", type: "time", value: f.fastEnd, onInput: setF('fastEnd') })] })] }), model.cols.exercises.some((e) => e.actual) && (_jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "Exercise" }), _jsx("div", { class: "form-grid three", children: model.cols.exercises.filter((e) => e.actual).map((e) => {
                            const t = lastTarget(e.def.key);
                            return _jsx(Field, { label: `${e.def.label}${e.def.unit === 'min' ? ' (min)' : ''}`, value: form.exercises[e.def.key], onInput: setE(e.def.key), placeholder: t != null ? `level ${t}` : '' }, e.def.key);
                        }) }), _jsxs("div", { class: "small muted", children: ["Easier with + and \u2212 and a timer on the ", _jsx("a", { href: "#/exercise", children: "Exercise" }), " tab. Walking comes from Oura."] })] })), !compact && supplements.length > 0 && (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "between", children: [_jsxs("div", { class: "section-label", children: ["Supplements ", _jsx("span", { class: "muted", style: { fontWeight: 400 }, children: "\u00B7 x only; tick on Today to log amounts" })] }), daily.length > 0 && (_jsx("button", { class: "btn", style: { minHeight: '36px' }, onClick: () => setForm({ ...form, supps: { ...form.supps, ...Object.fromEntries(daily.map((c) => [c.name, true])) } }), children: "All due \u2713" }))] }), _jsx("div", { class: "chips", children: supplements.map((c) => (_jsx("button", { class: "chip", "aria-pressed": form.supps[c.name] ? 'true' : 'false', title: c.plan || 'Not on plan', onClick: () => toggle(c.name), children: c.name }, c.name))) })] })), _jsx("div", { class: "card", children: _jsxs("label", { class: "field", children: [_jsx("span", { class: "section-label", children: "Meal note" }), _jsx("textarea", { rows: 2, value: f.mealNote, placeholder: "What you ate, if it's not in FatSecret", onInput: (e) => setF('mealNote')(e.target.value) })] }) }), _jsx("button", { class: "btn primary block", onClick: save, disabled: saving, children: saving ? 'Saving…' : 'Save to sheet' }), _jsx("div", { class: "small muted", style: { textAlign: 'center' }, children: "Only changed values are written. Cells with formulas are never touched." })] }));
}
export function LogPage({ date: param }) {
    const today = todayIso();
    const date = param && isIsoDate(param) && param <= today ? param : today;
    const go = (d) => (location.hash = `#/track/${d}`);
    const { model } = useApp();
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [_jsx("h1", { children: "Track" }), date === today && model && (_jsxs(_Fragment, { children: [_jsx(FastTodayCard, { model: model }), _jsxs("div", { class: "row", style: { flexWrap: 'wrap' }, children: [_jsx("a", { class: "btn small-btn", href: "#/fast/clock", children: "Day clock" }), _jsx("a", { class: "btn small-btn", href: "#/fast/timer", children: "Fast timer" }), _jsx("a", { class: "btn small-btn", href: "#/fast/history", children: "Fast history" }), _jsx("a", { class: "btn small-btn", href: "#/fast/days", children: "Your days" })] }), _jsx(DrinksCard, { model: model })] })), _jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "Day log" }), _jsxs("div", { class: "row", children: [_jsx("button", { class: "btn", "aria-label": "Previous day", onClick: () => go(addDays(date, -1)), children: "\u2039" }), _jsx("span", { style: { fontWeight: 600, minWidth: '92px', textAlign: 'center' }, children: formatWithDay(date) }), _jsx("button", { class: "btn", "aria-label": "Next day", disabled: date >= today, onClick: () => go(addDays(date, 1)), children: "\u203A" })] })] }), _jsx("a", { class: "small", href: `#/day/${date}`, style: { fontWeight: 600, alignSelf: 'flex-end' }, children: "See the whole day \u203A" }), _jsx(StatusBar, {}), _jsx(LogForm, { date: date }), _jsx(LifeEventsCard, { date: date })] }));
}
