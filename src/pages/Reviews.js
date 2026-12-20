import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { StatusBar } from '../ui/StatusBar';
import { addDays, todayIso } from '../data/dates';
import { summaryWeek } from '../calc/week';
import { shortDate } from '../ui/format';
import { defaultPeriod, nextPeriod, periodReview, prevPeriod } from '../calc/periodReview';
import { WeekReview } from './WeekCard';
const KINDS = [
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'quarter', label: 'Quarter' },
    { id: 'year', label: 'Year' },
];
export function ReviewsPage({ kind: raw }) {
    const { model } = useApp();
    const kind = KINDS.some((k) => k.id === raw) ? raw : 'week';
    return (_jsxs("div", { class: "page", style: { maxWidth: '760px' }, children: [_jsx("h1", { children: "Reviews" }), _jsx(StatusBar, {}), _jsx("div", { class: "seg wide", role: "group", "aria-label": "Review length", children: KINDS.map((k) => _jsx("button", { type: "button", "aria-pressed": k.id === kind ? 'true' : 'false', onClick: () => { location.hash = `#/reviews/${k.id}`; }, children: k.label }, k.id)) }), !model ? _jsx("div", { class: "card muted", children: "Loading\u2026" }) : kind === 'week' ? _jsx(WeekPart, { model: model }, "week") : _jsx(PeriodPart, { kind: kind, model: model }, kind)] }));
}
function Stepper({ title, onPrev, onNext, nextOff }) {
    return (_jsxs("div", { class: "between review-step", children: [_jsx("button", { class: "btn quiet", type: "button", onClick: onPrev, "aria-label": "Earlier", children: "\u2039" }), _jsx("b", { children: title }), _jsx("button", { class: "btn quiet", type: "button", disabled: nextOff, onClick: onNext, "aria-label": "Later", children: "\u203A" })] }));
}
function WeekPart({ model }) {
    const today = todayIso();
    const latest = summaryWeek(today);
    const [from, setFrom] = useState(latest.from);
    const week = { from, to: addDays(from, 6) };
    return (_jsxs(_Fragment, { children: [_jsx(Stepper, { title: `${shortDate(week.from)} – ${shortDate(week.to)}`, onPrev: () => setFrom(addDays(from, -7)), onNext: () => setFrom(addDays(from, 7)), nextOff: from >= latest.from }), _jsx(WeekReview, { model: model, week: week })] }));
}
export function Spark({ v }) {
    if (v.length < 2)
        return _jsx("span", { class: "spark" });
    const lo = Math.min(...v), hi = Math.max(...v);
    const W = 64, H = 20;
    const d = v.map((y, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (W - 2) + 1).toFixed(1)},${(H - 2 - ((y - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`).join('');
    return _jsx("svg", { class: "spark", width: W, height: H, viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true", children: _jsx("path", { d: d }) });
}
function MonthBars({ b }) {
    const have = b.bars.filter((x) => x.v);
    const lo = Math.min(...have.map((x) => x.v));
    const hi = Math.max(...have.map((x) => x.v));
    return (_jsxs("div", { class: "stack", style: { gap: '4px', marginTop: '12px' }, children: [_jsx("div", { class: "section-label", children: b.label }), _jsx("div", { class: "review-bars", role: "img", "aria-label": `${b.label}: ${have.map((x) => `${x.label} ${x.v.toLocaleString('en-NZ')}`).join(', ')}`, children: b.bars.map((x, i) => (_jsxs("div", { title: x.v ? `${x.label}: ${x.v.toLocaleString('en-NZ')}` : `${x.label}: no data`, children: [_jsx("div", { class: "bar-a", children: _jsx("i", { class: x.best ? 'best' : '', style: { height: x.v ? `${25 + (75 * (x.v - lo)) / (hi - lo || 1)}%` : '0' } }) }), _jsx("span", { children: x.label })] }, i))) })] }));
}
const NEXT = { month: 'next month', quarter: 'next quarter', year: 'next year' };
const THIS = { month: 'this month', quarter: 'this quarter', year: 'this year' };
function PeriodPart({ kind, model }) {
    const today = todayIso();
    const [p, setP] = useState(() => defaultPeriod(kind, today));
    const r = periodReview(model, p, today);
    const soFar = p.to >= today;
    const aim = model.reviews.find((x) => x.period === kind && x.week === r.prev.from && x.focus);
    return (_jsxs(_Fragment, { children: [_jsx(Stepper, { title: `${p.title}${soFar ? ' so far' : ''}`, onPrev: () => setP(prevPeriod(p)), onNext: () => setP(nextPeriod(p)), nextOff: nextPeriod(p).from > today }), _jsxs("div", { class: "card week", children: [_jsxs("div", { class: "week-top", children: [_jsxs("div", { class: "week-kicker", children: ["Your ", kind, " \u00B7 against ", r.prev.kind === 'year' ? r.prev.title : r.prev.kind === 'quarter' ? r.prev.title : r.prev.short] }), _jsx("div", { class: "week-head", children: r.headline }), aim && _jsxs("div", { class: "small", children: ["You aimed to: ", aim.focus] })] }), r.lines.length ? (_jsx("ul", { class: "plain month-lines", style: { marginTop: '8px' }, children: r.lines.map((l) => _jsxs("li", { children: [_jsx("span", { class: l.tone, children: l.text }), _jsx(Spark, { v: l.spark })] }, l.key)) })) : _jsxs("div", { class: "small muted", style: { marginTop: '10px' }, children: ["Not enough logged ", soFar ? `${THIS[kind]} yet` : 'then', " to say much."] }), r.bars.map((b) => _jsx(MonthBars, { b: b }, b.label)), r.happened.length > 0 && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "section-label", style: { marginTop: '12px' }, children: ["New ", THIS[kind]] }), _jsx("ul", { class: "plain month-lines", children: r.happened.map((h) => _jsx("li", { children: _jsx("span", { children: h }) }, h)) })] })), r.goals.length > 0 && _jsxs("div", { class: "banner", style: { marginTop: '12px' }, children: [_jsx("b", { children: "Goals:" }), " ", r.goals.join(' · ')] }), r.past.length > 0 && (_jsxs(_Fragment, { children: [_jsx("div", { class: "section-label", style: { marginTop: '12px' }, children: "Against past journeys" }), _jsx("ul", { class: "plain month-lines", children: r.past.map((h) => _jsx("li", { children: _jsx("span", { children: h }) }, h)) })] })), _jsxs("div", { class: "small muted", style: { marginTop: '8px' }, children: ["Against the ", kind, " before. Small changes are called steady."] })] }), _jsx(NextNote, { model: model, p: p }, p.key)] }));
}
/** "One thing for next month": optional, saved to the Reviews tab. */
function NextNote({ model, p }) {
    const { saveReview, toast } = useApp();
    const saved = model.reviews.find((x) => x.period === p.kind && x.week === p.from);
    const [text, setText] = useState(saved?.focus ?? '');
    const [editing, setEditing] = useState(!saved?.focus);
    const [busy, setBusy] = useState(false);
    if (!editing && saved?.focus) {
        return (_jsxs("div", { class: "card between", children: [_jsxs("span", { children: [_jsxs("b", { children: ["One thing for ", NEXT[p.kind], ":"] }), " ", saved.focus] }), _jsx("button", { class: "btn", type: "button", onClick: () => setEditing(true), children: "Change" })] }));
    }
    const save = async () => {
        setBusy(true);
        try {
            await saveReview({ week: p.from, period: p.kind, saved: new Date().toISOString().slice(0, 16).replace('T', ' '), onTrack: '', inTheWay: [], focus: text.trim(), note: '' });
            toast('Saved');
            setEditing(false);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsxs("label", { class: "field", children: [_jsxs("span", { children: [_jsxs("b", { children: ["One thing for ", NEXT[p.kind]] }), " ", _jsx("span", { class: "small muted", children: "(optional)" })] }), _jsx("input", { type: "text", value: text, onInput: (e) => setText(e.target.value), placeholder: "e.g. Back to 8,000 steps a day" })] }), _jsx("button", { class: "btn primary", type: "button", disabled: busy || !text.trim(), onClick: save, children: busy ? 'Saving…' : 'Save' }), _jsxs("div", { class: "small muted", children: ["Saved to the Reviews tab in your sheet, and shown at the top of the next ", p.kind, "'s review."] })] }));
}
