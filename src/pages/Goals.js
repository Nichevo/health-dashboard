import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso, weekStart } from '../data/dates';
import { IN_THE_WAY } from '../data/reviews';
import { chosenGoals, focusOptions, goalStatus, weekGoal } from '../calc/goals';
import { summaryWeek } from '../calc/week';
import { activityTargets } from '../calc/exerciseModel';
// Goals on Today, and the Sunday review that sits in the weekly summary.
/** The focus picked in the latest review, shown all of the next week. */
export function currentFocus(model, today = todayIso()) {
    const lastWeek = addDays(weekStart(today), -7);
    const r = [...model.reviews].reverse().find((x) => !x.period && x.week >= lastWeek && x.focus);
    return r?.focus ?? null;
}
/** Goals on Today. `top` (the weight chart) sits above the bars; the week's focus is a line in the plan. */
export function GoalsCard({ model, top }) {
    const today = todayIso();
    const gs = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
    const goals = chosenGoals(gs).map((k) => goalStatus(k, model, gs, today)).filter((g) => g != null);
    if (!goals.length && !top)
        return null;
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: "Your goals" }), _jsx("a", { class: "small", href: "#/setup", children: "Edit" })] }), top, goals.map((g) => (_jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsxs("div", { class: "between", style: { gap: '8px' }, children: [_jsx("span", { style: { fontWeight: 600 }, children: g.name }), _jsx("span", { class: "small muted", children: g.by })] }), _jsx("div", { class: "progress", children: _jsx("div", { style: { width: `${Math.round(g.progress * 100)}%`, background: g.onTrack === false ? 'var(--goal)' : undefined } }) }), _jsxs("div", { class: "between small", children: [_jsx("span", { class: "muted", children: g.now }), _jsx("span", { class: g.onTrack ? 'good' : g.onTrack === false ? 'warn-ink' : 'muted', style: { fontWeight: 600 }, children: g.pace })] })] }, g.kind)))] }));
}
/** Two minutes on Sunday: how the goals went, what got in the way, one focus for next week. */
export function SundayReview({ model }) {
    const { saveReview, toast } = useApp();
    const today = todayIso();
    const week = summaryWeek(today);
    const saved = model.reviews.find((r) => !r.period && r.week === week.from);
    const gs = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
    const goals = chosenGoals(gs).map((k) => weekGoal(k, model, gs, week, today)).filter((g) => g != null);
    const options = focusOptions(goals, null);
    const [inTheWay, setInTheWay] = useState(saved?.inTheWay ?? []);
    const [focus, setFocus] = useState(saved?.focus ?? options[0] ?? '');
    const [own, setOwn] = useState('');
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(!saved);
    if (!goals.length)
        return null;
    const onTrack = goals.filter((g) => g.onTrack).length;
    if (!editing && saved) {
        return (_jsxs("div", { class: "banner between", style: { marginTop: '12px' }, children: [_jsxs("span", { children: [_jsx("b", { children: "Review saved." }), " Focus next week: ", saved.focus || 'none picked', "."] }), _jsx("button", { class: "btn", type: "button", onClick: () => setEditing(true), children: "Change" })] }));
    }
    const save = async () => {
        setBusy(true);
        try {
            await saveReview({ week: week.from, period: '', saved: new Date().toISOString().slice(0, 16).replace('T', ' '), onTrack: `${onTrack} of ${goals.length}`, inTheWay, focus: own.trim() || focus, note: '' });
            toast('Review saved');
            setEditing(false);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "stack", style: { gap: '10px', marginTop: '12px' }, children: [_jsxs("div", { class: "section-label", children: ["Sunday review \u00B7 ", onTrack, " of ", goals.length, " goals on track"] }), _jsx("ul", { class: "plain week-lines", children: goals.map((g) => _jsxs("li", { children: [_jsx("span", { style: { flex: 1 }, children: g.text }), _jsx("b", { class: g.onTrack ? 'good' : g.onTrack === false ? 'warn-ink' : '', children: g.onTrack ? 'on track' : g.onTrack === false ? 'behind' : '' })] }, g.kind)) }), _jsx("div", { class: "small muted", children: "What got in the way? (tap any)" }), _jsx("div", { class: "chips", children: IN_THE_WAY.map((w) => {
                    const on = inTheWay.includes(w);
                    return _jsx("button", { type: "button", class: "chip", "aria-pressed": on ? 'true' : 'false', onClick: () => setInTheWay(on ? inTheWay.filter((x) => x !== w) : [...inTheWay, w]), children: w }, w);
                }) }), _jsx("div", { class: "small muted", children: "One focus for next week" }), _jsx("div", { class: "chips", children: options.map((o) => _jsx("button", { type: "button", class: "chip", "aria-pressed": !own && focus === o ? 'true' : 'false', onClick: () => { setFocus(o); setOwn(''); }, children: o }, o)) }), _jsxs("label", { class: "field", children: ["Or your own", _jsx("input", { type: "text", value: own, onInput: (e) => setOwn(e.target.value), placeholder: "e.g. Pack lunch on work days" })] }), _jsx("button", { class: "btn primary block", type: "button", disabled: busy, onClick: save, children: busy ? 'Saving…' : 'Save review' }), _jsx("div", { class: "small muted", children: "Saved to a Reviews tab in your sheet. Your focus shows on Today all next week." })] }));
}
