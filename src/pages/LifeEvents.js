import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { mean } from '../calc/stats';
import { LEAVE_OUT_BY_DEFAULT, LIFE_KINDS } from '../data/lifeEvents';
import { shortDate, signed } from '../ui/format';
// Life events: logged in Log, shaded on charts, and left out of tests.
export function LifeEventsCard({ date }) {
    const { model, addLifeEvent, endLifeEvent, toast } = useApp();
    const [kind, setKind] = useState('');
    const [from, setFrom] = useState(date);
    const [to, setTo] = useState('');
    const [note, setNote] = useState('');
    const [leaveOut, setLeaveOut] = useState(true);
    const [saving, setSaving] = useState(false);
    const [all, setAll] = useState(false);
    if (!model)
        return null;
    const today = todayIso();
    const pick = (k) => {
        setKind(k === kind ? '' : k);
        setLeaveOut(LEAVE_OUT_BY_DEFAULT.has(k));
        setFrom(date);
    };
    const save = async () => {
        setSaving(true);
        try {
            await addLifeEvent({ kind, from, to: to && to >= from ? to : null, note: note.trim(), leaveOut });
            toast(`Saved: ${kind} from ${shortDate(from)}.`);
            setKind('');
            setTo('');
            setNote('');
        }
        catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save.');
        }
        finally {
            setSaving(false);
        }
    };
    const end = async (i) => {
        const e = model.lifeEvents[i];
        try {
            await endLifeEvent(e, today < e.from ? e.from : today);
            toast(`${e.kind} ended ${shortDate(today)}.`);
        }
        catch (err) {
            toast(err instanceof Error ? err.message : 'Could not save.');
        }
    };
    const events = all ? model.lifeEvents : model.lifeEvents.slice(0, 3);
    const sick = model.lifeEvents.find((e) => e.kind === 'Sick' && e.from >= addDays(today, -21));
    const before = sick ? beforeSick(model, sick.from) : null;
    return (_jsxs("div", { class: "card", children: [_jsx("span", { class: "section-label", children: "Something going on?" }), _jsx("div", { class: "chips", style: { marginTop: '8px' }, children: LIFE_KINDS.map((k) => (_jsxs("button", { class: "chip", "aria-pressed": kind === k ? 'true' : 'false', onClick: () => pick(k), children: [_jsx("span", { class: `ev-dot ${k.toLowerCase()}` }), " ", k] }, k))) }), kind && (_jsxs("div", { class: "stack", style: { marginTop: '12px', gap: '10px' }, children: [_jsxs("div", { class: "grid2", children: [_jsxs("label", { class: "field", children: ["From", _jsx("input", { type: "date", value: from, max: today, onInput: (e) => setFrom(e.target.value) })] }), _jsxs("label", { class: "field", children: ["To", _jsx("input", { type: "date", value: to, min: from, onInput: (e) => setTo(e.target.value) }), _jsx("span", { class: "small muted", children: "Leave empty while it's still going" })] })] }), _jsxs("label", { class: "field", children: ["Note (optional)", _jsx("input", { type: "text", value: note, placeholder: "e.g. head cold", onInput: (e) => setNote(e.target.value) })] }), _jsxs("label", { class: "switch-row", children: [_jsx("input", { type: "checkbox", checked: leaveOut, onChange: (e) => setLeaveOut(e.target.checked) }), " Leave these days out of tests"] }), _jsx("button", { class: "btn primary", onClick: save, disabled: saving || !from, children: saving ? 'Saving…' : `Save ${kind.toLowerCase()}` }), _jsx("div", { class: "small muted", children: "Left out by default for Sick, Travel and Injury. Saved to a Life events tab in your sheet." })] })), model.lifeEvents.length > 0 && (_jsxs(_Fragment, { children: [_jsx("h2", { style: { marginTop: '16px' }, children: "Recent life events" }), _jsx("ul", { class: "plain events", children: events.map((e, i) => (_jsxs("li", { children: [_jsx("span", { class: `ev-dot ${e.kind.toLowerCase()}` }), _jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("b", { children: e.kind }), " ", _jsxs("span", { class: "muted", children: ["\u00B7 ", shortDate(e.from), e.to === e.from ? '' : ` – ${e.to ? shortDate(e.to) : 'now'}`] }), e.note && _jsx("div", { class: "small muted", children: e.note })] }), _jsxs("div", { class: "small muted", style: { textAlign: 'right' }, children: [e.leaveOut ? 'Left out of tests' : 'Kept in tests', !e.to && _jsx("div", { children: _jsx("button", { class: "link", onClick: () => end(i), children: "It's over" }) })] })] }, e.row))) }), model.lifeEvents.length > 3 && _jsx("button", { class: "link", onClick: () => setAll(!all), children: all ? 'Show fewer' : `See all ${model.lifeEvents.length}` })] })), before && (_jsxs("div", { class: "banner", style: { marginTop: '12px' }, children: [_jsxs("b", { children: ["Before you got sick (", shortDate(sick.from), "):"] }), " in the two nights before, your lowest heart rate was ", signed(before.hr, 0, 'bpm'), before.temp != null ? _jsxs(_Fragment, { children: [" and skin temperature ", signed(before.temp, 1, '°C')] }) : null, " against the 4 weeks before. The illness warning in Tests watches for that pattern."] }))] }));
}
/** Lowest HR and skin temperature on the 2 nights before a date, vs the 28 before those. */
function beforeSick(model, from) {
    const at = (d) => model.oura.byDate.get(d);
    const two = [addDays(from, -1), from].map(at);
    const base = [];
    for (let i = 2; i < 30; i++) {
        const v = at(addDays(from, -i))?.lowestHr;
        if (v != null)
            base.push(v);
    }
    const hrNow = mean(two.map((o) => o?.lowestHr).filter((v) => v != null));
    const hrBase = base.length >= 10 ? mean(base) : null;
    const temp = mean(two.map((o) => o?.tempDev).filter((v) => v != null));
    if (hrNow == null || hrBase == null)
        return null;
    return { hr: hrNow - hrBase, temp };
}
