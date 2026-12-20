import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { todayIso } from '../data/dates';
import { slowShifts } from '../calc/shifts';
import { shortDate } from '../ui/format';
// "Slow changes" on Insights: lasting steps up or down in body signals, both
// directions, with when each started. Shown only when there is one.
const val = (v, dp, unit) => `${v.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp })}${unit ? ` ${unit}` : ''}`;
export function SlowChangesCard({ model }) {
    const shifts = slowShifts(model.oura.days, todayIso());
    if (!shifts.length)
        return null;
    return (_jsxs("div", { class: "card learn", children: [_jsxs("div", { class: "between", style: { padding: '6px 0 2px' }, children: [_jsx("b", { children: "Slow changes" }), _jsx("span", { class: "small muted", children: "lasting 4+ weeks" })] }), shifts.map((s) => (_jsxs("a", { href: s.href, class: "learn-row", style: { color: 'inherit' }, children: [_jsxs("div", { style: { minWidth: 0 }, children: [_jsxs("div", { class: "learn-kind", children: ["Since the week of ", shortDate(s.from), " \u00B7 ", s.weeks, " weeks"] }), _jsxs("div", { style: { fontWeight: 600 }, children: [s.label, " ", s.up ? 'up' : 'down', ", ", val(s.before, s.dp, s.unit), " to ", val(s.after, s.dp, s.unit)] })] }), _jsx("span", { class: `status-pill ${s.good ? 'good' : 'warn'}`, children: s.good ? 'Better' : 'Worse' })] }, s.id))), _jsx("div", { class: "small muted", style: { padding: '6px 0 2px' }, children: "Weekly averages since then against the 8 weeks before. Check what changed around that week: a new habit, supplement or season." })] }));
}
