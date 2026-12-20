import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useApp } from '../state';
import { explainDay } from '../calc/explain';
import { sizeText } from '../calc/effect';
import { useFindings } from './useFindings';
import { findingHref } from './Findings';
// "Why was this day like this?" on the one-day view: for each body signal
// outside your usual range, what your findings say about what you did.
const dp = (n) => (Math.abs(n) < 20 ? 1 : 0);
export function DayWhy({ date, rows }) {
    const { model } = useApp();
    const result = useFindings();
    if (!model || !result)
        return null;
    const all = explainDay(rows, result.findings, model.byDate, date);
    if (!all.length)
        return null;
    return (_jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsx("h2", { children: "Why was this day like this?" }) }), _jsx("div", { class: "stack", style: { gap: '12px' }, children: all.map((e) => {
                    const unit = rows.find((r) => r.label === e.label)?.text.replace(/^[\d.,\s−-]+/, '') ?? '';
                    const left = e.off - e.explained;
                    const done = e.reasons.filter((r) => r.done);
                    return (_jsxs("div", { children: [_jsxs("div", { children: [_jsxs("b", { children: [e.label, " ", e.off > 0 ? 'higher' : 'lower', " than usual"] }), " ", _jsxs("span", { class: "small muted", children: ["\u00B7 ", e.value.toFixed(dp(e.value)), " against a usual middle of ", e.usualMid.toFixed(dp(e.usualMid)), " (", e.off > 0 ? '+' : '−', Math.abs(e.off).toFixed(dp(e.off)), unit ? ` ${unit}` : '', ")"] })] }), e.reasons.length ? (_jsx("ul", { class: "plain why-list", children: e.reasons.map((r) => (_jsxs("li", { children: [_jsx("a", { href: findingHref(r.key), children: r.text }), _jsx("span", { class: `small ${r.done ? (r.helps ? 'good' : 'warn-ink') : 'muted'}`, children: r.done ? `usually ${sizeText(r.gap, unit)}` : 'would usually push the other way' })] }, r.key))) })) : _jsx("div", { class: "small muted", children: "None of your findings so far explain this one." }), done.length > 0 && _jsxs("div", { class: "small muted", children: ["Together these usually account for ", sizeText(e.explained, unit), ". ", Math.abs(left) >= Math.abs(e.off) * 0.25 ? `About ${sizeText(left, unit)} isn't explained by anything you logged.` : 'That covers most of it.'] })] }, e.label));
                }) }), _jsx("div", { class: "small muted", style: { marginTop: '8px' }, children: "Only uses findings that are Worth acting on or Real but small, for the day before (sleep, HRV, readiness) or the same day. Sizes are usual effects, not exact." })] }));
}
