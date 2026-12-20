import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { StatusBar } from '../ui/StatusBar';
import { TOPICS } from './Trends';
import { IconPlus } from '../ui/icons';
import { endOf, progress } from '../calc/experiments';
import { evaluate, VERDICT_LABEL } from '../calc/testEngine';
import { LearnList, learnRows } from './learnRows';
import { topicSummary } from '../calc/insightSummary';
import { WhatsNewCard } from './WhatsNew';
import { SlowChangesCard } from './SlowChanges';
// The Insights tab: what's new first (new findings and warnings on the rise),
// then every Trends topic with a one-line summary, then running tests and the
// Tests lists in one card.
const RUNNING_SHOWN = 3;
/** Clearest answers first. */
const VERDICT_ORDER = { clear: 0, leaning: 1, early: 2, none: 3, collecting: 4, not_started: 5 };
const WORTH_SHOWN = 3;
/** The few things most worth knowing, highest importance first. */
function WorthKnowing({ model, today }) {
    const rows = learnRows(model, today, { allFindings: true });
    if (!rows.length)
        return null;
    const top = rows.slice(0, WORTH_SHOWN);
    const more = rows.length - top.length;
    return (_jsxs("div", { class: "card learn", children: [_jsxs("div", { class: "between", style: { padding: '6px 0 2px' }, children: [_jsx("b", { children: "Worth knowing" }), _jsxs("span", { class: "small muted", children: ["top ", top.length, " by importance"] })] }), _jsx(LearnList, { rows: top }), more > 0 && _jsxs("a", { class: "small", href: "#/tests", style: { fontWeight: 600, padding: '10px 0 2px', display: 'block' }, children: [more, " more, lower importance \u203A"] })] }));
}
function Rows({ rows }) {
    return (_jsx(_Fragment, { children: rows.map((r) => (_jsxs("a", { href: r.href, class: "learn-row", style: { color: 'inherit' }, children: [_jsxs("div", { style: { minWidth: 0 }, children: [_jsx("div", { class: "learn-kind", children: r.kind }), _jsx("div", { style: { fontWeight: 600 }, children: r.what })] }), _jsx("span", { class: `status-pill${r.tone === 'good' ? ' good' : r.tone === 'warn' ? ' warn' : ''}`, children: r.pill })] }, r.key))) }));
}
function TestsCard({ model, today }) {
    const [all, setAll] = useState(false);
    const { exps, tests } = useMemo(() => {
        const exps = [];
        for (const e of model.experiments) {
            if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today)
                continue;
            const p = progress(e, model.byDate, today);
            exps.push({ key: `exp-${e.id}`, kind: 'Experiment', what: e.name, pill: `Day ${Math.min(p.days + 1, p.total)} of ${p.total}`, href: `#/tests/exp~${e.id}` });
        }
        const tests = [];
        for (const t of model.tests) {
            if (t.kind !== 'compare' || !t.start || t.start > today || (t.end && t.end < addDays(today, -7)))
                continue;
            const r = evaluate(t, model.testByDate, today);
            tests.push({ key: `test-${t.id}`, kind: 'Test', what: t.name, pill: `${VERDICT_LABEL[r.verdict]} · ${r.test.length} vs ${r.comparison.length}`, tone: r.verdict === 'clear' ? 'good' : undefined, href: `#/tests/${t.id}`, order: VERDICT_ORDER[r.verdict] ?? 9 });
        }
        tests.sort((a, b) => a.order - b.order);
        return { exps, tests };
    }, [model, today]);
    const findings = model.findings.filter((r) => !r.archivedOn).length;
    const summary = [exps.length && `${exps.length} experiment${exps.length === 1 ? '' : 's'}`, tests.length && `${tests.length} test${tests.length === 1 ? '' : 's'} running`].filter(Boolean).join(', ') || 'Nothing running';
    const shown = all ? tests : tests.slice(0, RUNNING_SHOWN);
    return (_jsxs(_Fragment, { children: [_jsx("div", { class: "section-label", children: "Tests" }), _jsxs("div", { class: "card learn", children: [_jsxs("div", { class: "card-title", style: { marginTop: '6px' }, children: [_jsx("h2", { style: { fontSize: '15px' }, children: summary }), _jsxs("a", { class: "btn small-btn", href: "#/tests/new", children: [_jsx(IconPlus, {}), "New test"] })] }), _jsx(Rows, { rows: [...exps, ...shown] }), tests.length > RUNNING_SHOWN && (_jsx("button", { type: "button", class: "link-btn", style: { padding: '10px 0', fontWeight: 600 }, onClick: () => setAll(!all), children: all ? 'Show fewer' : `Show all ${tests.length} running ›` })), _jsxs("a", { class: "ex-move", href: "#/tests", children: [_jsx("b", { style: { flex: 1 }, children: "Findings" }), _jsxs("span", { class: "small muted", children: [findings ? `${findings} · ` : '', "from your history \u203A"] })] }), _jsxs("a", { class: "ex-move", href: "#/tests?experiments", children: [_jsx("b", { style: { flex: 1 }, children: "Experiments" }), _jsx("span", { class: "small muted", children: "planned on and off days \u203A" })] }), _jsxs("a", { class: "ex-move", href: "#/tests?focused", children: [_jsx("b", { style: { flex: 1 }, children: "Focused tests" }), _jsx("span", { class: "small muted", children: "things you change on purpose \u203A" })] })] })] }));
}
export function InsightsPage() {
    const { model } = useApp();
    const today = todayIso();
    const groups = ['Body', 'Food'];
    const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const running = model ? model.experiments.filter((e) => !/done|stopped/i.test(e.status) && e.start <= today && endOf(e) >= today).length + model.tests.filter((t) => t.kind === 'compare' && t.start && t.start <= today && !(t.end && t.end < today)).length : 0;
    const findings = model ? model.findings.filter((r) => !r.archivedOn && r.group === 'confirmed').length : 0;
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [_jsx("h1", { children: "Insights" }), _jsx(StatusBar, {}), _jsxs("nav", { class: "insights-top", "aria-label": "Insights sections", children: [_jsxs("a", { href: "#/insights", onClick: (e) => { e.preventDefault(); jump('ins-body'); }, children: [_jsx("b", { children: "Body" }), _jsx("span", { children: "weight, sleep, heart\u2026" })] }), _jsxs("a", { href: "#/insights", onClick: (e) => { e.preventDefault(); jump('ins-food'); }, children: [_jsx("b", { children: "Food" }), _jsx("span", { children: "carbs, fasting, drinks\u2026" })] }), _jsxs("a", { href: `#/day/${today}`, children: [_jsx("b", { children: "Day" }), _jsx("span", { children: "one day, hour by hour" })] }), _jsxs("a", { href: "#/explore", children: [_jsx("b", { children: "Explore" }), _jsx("span", { children: "compare any two" })] }), _jsxs("a", { href: "#/reviews/month", children: [_jsx("b", { children: "Reviews" }), _jsx("span", { children: "week, month, quarter, year" })] }), _jsxs("a", { href: "#/tests", children: [_jsx("b", { children: "Tests" }), _jsxs("span", { children: [running ? `${running} running · ` : '', findings, " worth acting on"] })] })] }), _jsx(WhatsNewCard, { today: today }), model && _jsx(WorthKnowing, { model: model, today: today }), model && _jsx(SlowChangesCard, { model: model }), groups.map((g) => (_jsxs("div", { id: g === 'Body' ? 'ins-body' : 'ins-food', class: "stack", style: { gap: '8px', scrollMarginTop: '16px' }, children: [_jsx("div", { class: "section-label", children: g }), _jsx("div", { class: "insight-grid", children: TOPICS.filter((t) => t.group === g).map((t) => {
                            const sum = model ? topicSummary(model, t.id, today) : null;
                            return (_jsxs("a", { class: "insight-tile", href: `#/trends/${t.id}`, children: [_jsx("span", { children: t.label }), sum && _jsx("span", { class: "insight-sum", children: sum })] }, t.id));
                        }) })] }, g))), model && _jsx(TestsCard, { model: model, today: today })] }));
}
