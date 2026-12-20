import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { todayIso } from '../../data/dates';
import { LAB_COLUMNS, LAB_IDEAS } from '../../data/labs';
import { shortDate } from '../../ui/format';
import { Card } from './common';
// Blood tests from the Labs tab. Until there are results: what to ask about.
function latestByTest(labs) {
    const by = new Map();
    for (const r of labs) {
        const k = r.test.toLowerCase();
        by.set(k, [...(by.get(k) ?? []), r]);
    }
    return [...by.values()].map((rs) => ({ last: rs[rs.length - 1], prev: rs.length > 1 ? rs[rs.length - 2] : null, count: rs.length }));
}
const outside = (r) => r.value != null && ((r.low != null && r.value < r.low) || (r.high != null && r.value > r.high));
function RangeBar({ r }) {
    if (r.value == null || (r.low == null && r.high == null))
        return null;
    const lo = r.low ?? 0;
    const hi = r.high ?? lo * 2;
    const span = Math.max(hi - lo, 1e-9);
    const min = lo - span * 0.5;
    const max = hi + span * 0.5;
    const at = (v) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
    return (_jsxs("div", { class: "labbar", "aria-hidden": "true", children: [_jsx("span", { class: "band", style: { left: at(lo), width: `calc(${at(hi)} - ${at(lo)})` } }), _jsx("span", { class: `dot${outside(r) ? ' out' : ''}`, style: { left: at(r.value) } })] }));
}
function AddResult() {
    const { addLabs, toast } = useApp();
    const [f, setF] = useState({ date: todayIso(), test: '', text: '', unit: '', low: '', high: '', lab: '' });
    const [busy, setBusy] = useState(false);
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    const save = async () => {
        if (!f.test.trim() || !f.text.trim())
            return toast('Add a test name and a result.');
        setBusy(true);
        try {
            const num = (v) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
            await addLabs([{ date: f.date, test: f.test.trim(), text: f.text.trim(), unit: f.unit.trim(), low: num(f.low), high: num(f.high), lab: f.lab.trim(), note: '' }]);
            toast('Result saved');
            setF({ ...f, test: '', text: '', unit: '', low: '', high: '' });
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs(Card, { title: "Add a result", note: "One row per result in the Labs tab. You can also type them straight into the sheet.", children: [_jsxs("div", { class: "grid2", children: [_jsxs("label", { class: "field", children: ["Date", _jsx("input", { type: "date", value: f.date, onInput: set('date') })] }), _jsxs("label", { class: "field", children: ["Test", _jsx("input", { type: "text", value: f.test, onInput: set('test'), placeholder: "e.g. HbA1c" })] }), _jsxs("label", { class: "field", children: ["Result", _jsx("input", { type: "text", inputMode: "decimal", value: f.text, onInput: set('text') })] }), _jsxs("label", { class: "field", children: ["Unit", _jsx("input", { type: "text", value: f.unit, onInput: set('unit'), placeholder: "e.g. mmol/mol" })] }), _jsxs("label", { class: "field", children: ["Range low", _jsx("input", { type: "text", inputMode: "decimal", value: f.low, onInput: set('low') })] }), _jsxs("label", { class: "field", children: ["Range high", _jsx("input", { type: "text", inputMode: "decimal", value: f.high, onInput: set('high') })] })] }), _jsx("button", { class: "btn primary block", type: "button", style: { marginTop: '10px' }, disabled: busy, onClick: save, children: busy ? 'Saving…' : 'Save result' })] }));
}
export function LabsTopic() {
    const { model } = useApp();
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const labs = model.labs;
    const tests = latestByTest(labs);
    const lastDate = labs.length ? labs[labs.length - 1].date : null;
    return (_jsxs(_Fragment, { children: [labs.length === 0 ? (_jsxs("div", { class: "banner", children: [_jsx("b", { children: "No blood test results yet." }), " When you have some, add them below or in a ", _jsx("b", { children: model.settings.tabs.labs }), " tab (", LAB_COLUMNS.join(', '), "), and they'll show here with their ranges and how they've changed."] })) : (_jsx(Card, { title: "Latest results", note: `Last test ${shortDate(lastDate)}. The green band is the lab's range; orange dots are outside it.`, children: _jsx("ul", { class: "plain", children: tests.map(({ last, prev, count }) => (_jsxs("li", { class: "stack", style: { gap: '6px', padding: '10px 0', borderBottom: '1px solid var(--grid)' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: last.test }), _jsxs("span", { children: [_jsx("b", { children: last.text }), " ", _jsx("span", { class: "small muted", children: last.unit })] })] }), _jsx(RangeBar, { r: last }), _jsxs("div", { class: "between small muted", children: [_jsx("span", { children: last.low != null || last.high != null ? `Range ${last.low ?? ''}${last.low != null && last.high != null ? ' to ' : last.high != null ? 'under ' : ' or more'}${last.high ?? ''}` : 'No range given' }), _jsx("span", { children: prev ? `was ${prev.text} on ${shortDate(prev.date)}` : count === 1 ? `on ${shortDate(last.date)}` : '' })] })] }, last.test))) }) })), _jsx(AddResult, {}), _jsx(Card, { title: "Tests worth asking about", note: "Tests people on low carb and fasting often ask their doctor about. A starting point for that conversation, not advice.", children: LAB_IDEAS.map((g) => (_jsxs("div", { style: { marginBottom: '8px' }, children: [_jsx("div", { class: "section-label", children: g.group }), _jsx("ul", { class: "plain", children: g.tests.map((t) => _jsxs("li", { class: "small", style: { padding: '4px 0' }, children: [_jsx("b", { children: t.name }), ": ", t.why] }, t.name)) })] }, g.group))) })] }));
}
