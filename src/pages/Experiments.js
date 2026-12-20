import { jsxs as _jsxs, jsx as _jsx } from "preact/jsx-runtime";
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { suppHabitNames } from '../data/store';
import { RULE_LABELS } from '../data/tests';
import { SCHEDULE_LABEL, newExperimentId } from '../data/experiments';
import { tagsFrom } from '../data/checkins';
import { OUTCOMES, sourceOptions } from '../calc/testEngine';
import { habitOn, prepare } from '../calc/findings';
import { endOf, planOn, progress, readExperiment } from '../calc/experiments';
import { pct, sizeText } from '../calc/effect';
import { shortDate } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { GROUP_LABEL } from './Findings';
// Planned experiments: switch one habit on and off on a schedule the app
// sets, follow it on Today, and read what changed. Shown in the app only.
const isRunning = (e, today) => !/done|stopped/i.test(e.status) && e.start <= today && endOf(e) >= today;
const isPlanned = (e, today) => !/done|stopped/i.test(e.status) && e.start > today;
/** On Today: what the plan says for today, for each running experiment. */
export function ExperimentTodayCard({ model }) {
    const today = todayIso();
    const running = model.experiments.filter((e) => isRunning(e, today));
    if (!running.length)
        return null;
    return (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "section-label", children: ["Experiment", running.length > 1 ? 's' : ''] }), running.map((e) => {
                const p = progress(e, model.byDate, today);
                const on = p.today;
                const mismatch = p.doneToday != null && on != null && p.doneToday !== on;
                return (_jsxs("a", { href: `#/tests/exp~${e.id}`, class: "stack", style: { color: 'inherit', gap: '4px' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: e.name }), _jsx("span", { class: `status-pill ${on ? 'strong' : ''}`, children: on ? 'On day' : 'Off day' })] }), _jsx("div", { children: on ? `Today: ${e.habitName.toLowerCase()}.` : `Today: no ${e.habitName.toLowerCase()}.` }), _jsxs("div", { class: "small muted", children: ["Day ", Math.min(p.days + 1, p.total), " of ", p.total, " \u00B7 followed ", p.followed, " of ", p.followed + p.missed, " logged days", mismatch ? ' · today\'s log doesn\'t match the plan yet' : ''] })] }, e.id));
            })] }));
}
/** The Experiments section of the Tests page. */
export function ExperimentsTab() {
    const { model } = useApp();
    const today = todayIso();
    if (!model)
        return null;
    const xs = model.experiments;
    const groups = [
        ['Running', xs.filter((e) => isRunning(e, today))],
        ['Planned', xs.filter((e) => isPlanned(e, today))],
        ['Finished', xs.filter((e) => !isRunning(e, today) && !isPlanned(e, today))],
    ];
    return (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "between", children: [_jsx("div", { class: "small muted", style: { flex: 1 }, children: "Switch one habit on and off on a schedule, so the days with and without it are alike in everything else. Today shows what to do each day." }), _jsxs("a", { class: "btn primary", href: "#/tests/exp-new", children: [_jsx(IconPlus, {}), "Plan one"] })] }), !xs.length && _jsx("div", { class: "card muted", children: "No experiments yet. Plan one here, or from any finding that's still building." }), groups.map(([title, list]) => list.length > 0 && (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: [title, " (", list.length, ")"] }), list.map((e) => {
                        const p = progress(e, model.byDate, today);
                        return (_jsxs("a", { class: "card stack", href: `#/tests/exp~${e.id}`, style: { color: 'inherit', gap: '4px' }, children: [_jsx("b", { children: e.name }), _jsxs("div", { class: "small muted", children: [SCHEDULE_LABEL[e.schedule], " \u00B7 ", shortDate(e.start), " to ", shortDate(endOf(e)), " \u00B7 ", e.outcomes.map((o) => OUTCOMES.find((x) => x.id === o)?.label ?? o).join(', ')] }), p.days > 0 && _jsxs("div", { class: "small", children: ["Followed ", p.followed, " of ", p.followed + p.missed, " logged days \u00B7 ", p.onDays, " with, ", p.offDays, " without"] })] }, e.id));
                    })] }, title)))] }));
}
function Calendar({ e, model }) {
    const today = todayIso();
    const days = [];
    for (let d = e.start; d <= endOf(e); d = addDays(d, 1))
        days.push(d);
    return (_jsx("div", { class: "exp-cal", role: "img", "aria-label": "Plan by day: filled is an on day, a tick is a day that matched the plan", children: days.map((d) => {
            const on = planOn(e, d);
            const did = d < today ? habitOn(model.byDate.get(d), e.source, e.rule, e.value) : null;
            const mark = did == null ? '' : did === on ? '✓' : '✗';
            return _jsx("span", { class: `exp-day${on ? ' on' : ''}${d === today ? ' today' : ''}`, title: `${shortDate(d)}: ${on ? 'on' : 'off'}${mark ? (mark === '✓' ? ', followed' : ', not followed') : ''}`, children: mark || Number(d.slice(8)) }, d);
        }) }));
}
function ReadLine({ r }) {
    const o = OUTCOMES.find((x) => x.id === r.outcome);
    const label = o?.label ?? r.outcome;
    const e = r.effect;
    if (!e || !r.own || r.own.test < 3 || r.own.other < 3) {
        return _jsxs("li", { children: [_jsx("span", { style: { flex: 1 }, children: label }), _jsx("span", { class: "muted", children: "needs a few more days each way" })] });
    }
    const better = e.better === 'higher' ? (r.own.gap ?? 0) > 0 : (r.own.gap ?? 0) < 0;
    return (_jsxs("li", { class: "stack", style: { gap: '2px', alignItems: 'stretch' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: label }), _jsx("span", { class: `status-pill ${e.group === 'confirmed' ? 'strong' : e.group === 'building' ? 'warn' : ''}`, children: e.group ? (e.group === 'confirmed' ? (e.helps ? 'Helps' : 'Worse') : GROUP_LABEL[e.group]) : 'Not clear yet' })] }), _jsxs("div", { class: "small", children: ["During the experiment: ", sizeText(r.own.gap, e.unit), " on days with it (", r.own.test, " days) vs without (", r.own.other, "), ", better ? 'better' : 'worse', "."] }), e.group !== 'focus' && _jsxs("div", { class: "small muted", children: ["With your history: ", pct(e.sure), " sure there's a difference, ", pct(e.pNotice), " sure it's at least ", sizeText(e.notice, e.unit).replace(/^[+−]/, ''), "."] })] }));
}
export function ExperimentDetail({ id }) {
    const { model, saveExperiment, toast } = useApp();
    const today = todayIso();
    const e = model?.experiments.find((x) => x.id === id);
    const reads = useMemo(() => (model && e ? readExperiment(e, prepare(model.testByDate, today, e.outcomes, model.settings.raw), today) : []), [model, e, today]);
    const [busy, setBusy] = useState(false);
    if (!model)
        return null;
    if (!e)
        return _jsxs("div", { class: "page", children: [_jsx("a", { href: "#/tests?experiments", children: "\u2039 Experiments" }), _jsx("div", { class: "card muted", children: "That experiment isn't in your sheet." })] });
    const p = progress(e, model.byDate, today);
    const setStatus = async (status) => {
        setBusy(true);
        try {
            await saveExperiment({ ...e, status });
            toast(status === 'Running' ? 'Experiment restarted' : `Experiment marked ${status.toLowerCase()}`);
        }
        catch (err) {
            toast(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [_jsx("a", { href: "#/tests?experiments", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Experiments" }), _jsx("h1", { children: e.name }), _jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "small muted", children: [SCHEDULE_LABEL[e.schedule], " \u00B7 ", shortDate(e.start), " to ", shortDate(endOf(e)), " (", e.weeks, " weeks) \u00B7 ", e.status] }), p.today != null && !p.finished && _jsxs("div", { children: [_jsx("b", { children: "Today:" }), " ", p.today ? e.habitName.toLowerCase() : `no ${e.habitName.toLowerCase()}`, "."] }), _jsx(Calendar, { e: e, model: model }), _jsxs("div", { class: "small", children: ["Followed ", p.followed, " of ", p.followed + p.missed, " logged days", p.unknown ? `, ${p.unknown} not logged` : '', ". Days count by what you actually did, so a missed day still helps."] })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "What changed" }), _jsx("ul", { class: "plain week-lines", children: reads.map((r) => _jsx(ReadLine, { r: r }, r.outcome)) }), _jsx("div", { class: "small muted", children: "The experiment's weeks are read as their own period and pooled with your history, the same way Findings work." })] }), _jsxs("div", { class: "row", style: { gap: '8px', flexWrap: 'wrap' }, children: [!/done|stopped/i.test(e.status) && _jsx("button", { class: "btn", type: "button", disabled: busy, onClick: () => setStatus('Stopped'), children: "Stop early" }), !/done/i.test(e.status) && _jsx("button", { class: "btn", type: "button", disabled: busy, onClick: () => setStatus('Done'), children: "Mark done" }), /done|stopped/i.test(e.status) && _jsx("button", { class: "btn", type: "button", disabled: busy, onClick: () => setStatus('Running'), children: "Restart" })] })] }));
}
const rulesFor = (kind) => (kind === 'flag' ? ['marked'] : kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked']);
export function ExperimentNew() {
    const { model, saveExperiment, toast } = useApp();
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    const today = todayIso();
    const sources = useMemo(() => sourceOptions(model ? suppHabitNames(model) : [], tagsFrom(model?.settings.checkinTags)), [model]);
    const [f, setF] = useState({
        name: q.get('name') ?? '',
        source: q.get('source') ?? sources[0]?.id ?? '',
        rule: (q.get('rule') || 'marked'),
        value: q.get('value') ?? '',
        habitName: q.get('name') ?? '',
        out1: q.get('outcome') ?? 'sleep_score_night',
        out2: '',
        schedule: 'weeks',
        weeks: '6',
        start: addDays(today, 1),
    });
    const [busy, setBusy] = useState(false);
    if (!model)
        return null;
    const src = sources.find((s) => s.id === f.source);
    const rules = rulesFor(src?.kind);
    const rule = rules.includes(f.rule) ? f.rule : rules[0];
    const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
    const running = model.experiments.filter((e) => isRunning(e, today) || isPlanned(e, today));
    const preview = Array.from({ length: 14 }, (_, i) => addDays(f.start, i));
    const draft = { id: 'preview', start: f.start, weeks: Number(f.weeks) || 6, schedule: f.schedule };
    const save = async () => {
        const habitName = f.habitName.trim() || src?.label || f.source;
        setBusy(true);
        try {
            const id = newExperimentId(model.experiments);
            await saveExperiment({
                id, name: f.name.trim() || `${habitName}: does it change ${(OUTCOMES.find((o) => o.id === f.out1)?.label ?? f.out1).toLowerCase()}?`,
                source: f.source, rule, value: rule === 'marked' ? '' : f.value, habitName,
                outcomes: [f.out1, f.out2].filter(Boolean), schedule: f.schedule, start: f.start, weeks: Number(f.weeks) || 6, status: 'Running', note: '',
            });
            toast('Experiment saved. Today shows what to do each day.');
            location.hash = `#/tests/exp~${id}`;
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [_jsx("a", { href: "#/tests?experiments", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Experiments" }), _jsx("h1", { children: "Plan an experiment" }), running.length > 0 && _jsxs("div", { class: "alert", children: [_jsx("b", { children: "One at a time works best" }), _jsxs("p", { children: [running.map((e) => e.name).join(', '), " is already planned or running. Two changes at once make both harder to read."] })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "1. The habit you'll switch on and off" }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Data", _jsx("select", { value: f.source, onChange: (ev) => setF({ ...f, source: ev.target.value, rule: '' }), children: sources.map((s) => _jsx("option", { value: s.id, children: s.label }, s.id)) })] }), _jsxs("label", { class: "field", children: ["Rule", _jsx("select", { value: rule, onChange: set('rule'), children: rules.map((r) => _jsx("option", { value: r, children: RULE_LABELS[r] }, r)) })] }), rule !== 'marked' && _jsxs("label", { class: "field", style: { gridColumn: '1 / -1' }, children: [rule.endsWith('time') ? 'Time (HH:MM)' : 'Value', _jsx("input", { value: f.value, onInput: set('value'), inputMode: rule.endsWith('time') ? 'text' : 'decimal' })] })] }), _jsxs("label", { class: "field", children: ["In plain words (shown on Today)", _jsx("input", { value: f.habitName, onInput: set('habitName'), placeholder: src?.label ?? 'e.g. Magnesium at night' })] }), _jsx("div", { class: "small muted", children: "The app ticks each day from your normal logs, so there's nothing extra to enter." })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "2. What should change (up to 2)" }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Outcome", _jsx("select", { value: f.out1, onChange: set('out1'), children: OUTCOMES.map((o) => _jsx("option", { value: o.id, children: o.label }, o.id)) })] }), _jsxs("label", { class: "field", children: ["And (optional)", _jsxs("select", { value: f.out2, onChange: set('out2'), children: [_jsx("option", { value: "", children: "Nothing else" }), OUTCOMES.filter((o) => o.id !== f.out1).map((o) => _jsx("option", { value: o.id, children: o.label }, o.id))] })] })] })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "3. Schedule" }), _jsx("div", { class: "chips", children: Object.keys(SCHEDULE_LABEL).map((s) => _jsx("button", { type: "button", class: "chip", "aria-pressed": f.schedule === s ? 'true' : 'false', onClick: () => setF({ ...f, schedule: s }), children: SCHEDULE_LABEL[s] }, s)) }), _jsx("div", { class: "small muted", children: f.schedule === 'weeks' ? 'Best for things that build up over days (supplements, sleep habits).' : 'Best for things that act the same day or night (late coffee, an evening walk).' }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Start", _jsx("input", { type: "date", value: f.start, onInput: set('start') })] }), _jsxs("label", { class: "field", children: ["Weeks", _jsx("select", { value: f.weeks, onChange: set('weeks'), children: ['4', '6', '8'].map((w) => _jsx("option", { children: w }, w)) })] })] }), _jsx("div", { class: "small muted", children: "First two weeks (filled = on):" }), _jsx("div", { class: "exp-cal", children: preview.map((d) => _jsx("span", { class: `exp-day${planOn(draft, d) ? ' on' : ''}`, title: shortDate(d), children: Number(d.slice(8)) }, d)) })] }), _jsxs("label", { class: "field", children: ["Name (optional)", _jsx("input", { value: f.name, onInput: set('name'), placeholder: "e.g. Magnesium and sleep" })] }), _jsx("button", { class: "btn primary block", type: "button", disabled: busy || !f.source || !f.out1, onClick: save, children: busy ? 'Saving…' : 'Start experiment' }), _jsx("div", { class: "small muted", children: "Saved to an Experiments tab in your sheet. It shows on Today only, no phone alerts." })] }));
}
