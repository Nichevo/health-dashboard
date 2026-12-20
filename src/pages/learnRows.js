import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { addDays } from '../data/dates';
import { endOf, progress } from '../calc/experiments';
import { evaluate, VERDICT_LABEL } from '../calc/testEngine';
import { evaluateAlert, retestsDue } from '../calc/testKinds';
import { IMPORTANCE_RANK, alertImportance, findingImportance, testImportance } from '../calc/importance';
import { findingHref } from './Findings';
import { ImpBars } from '../ui/ImpBars';
import { findingNews } from './useFindings';
export function learnRows(model, today, opts = {}) {
    const rows = [];
    for (const e of model.experiments) {
        if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today)
            continue;
        const p = progress(e, model.byDate, today);
        rows.push({ key: `exp-${e.id}`, kind: 'Experiment', what: e.name, pill: `Day ${Math.min(p.days + 1, p.total)} of ${p.total}`, href: `#/tests/exp~${e.id}`, level: 'medium' });
    }
    for (const t of model.tests) {
        if (t.kind !== 'compare' || !t.start || t.start > today || (t.end && t.end < addDays(today, -7)))
            continue;
        const r = evaluate(t, model.testByDate, today);
        rows.push({ key: `test-${t.id}`, kind: 'Test running', what: t.name, pill: `${VERDICT_LABEL[r.verdict]} · ${r.test.length} vs ${r.comparison.length}`, tone: r.verdict === 'clear' ? 'good' : undefined, href: `#/tests/${t.id}`, level: testImportance(r.verdict) });
    }
    const news = findingNews(model, today);
    const newKeys = new Set(news.map((r) => r.key));
    for (const r of news) {
        rows.push({ key: `find-${r.key}`, kind: 'New finding', what: r.name, pill: r.group === 'confirmed' ? 'Worth acting on' : 'Faded', tone: r.group === 'confirmed' ? 'good' : undefined, href: findingHref(r.key), level: r.group === 'faded' ? 'low' : findingImportance(r.key, r.group, r.importance, model.settings).level });
    }
    if (opts.allFindings) {
        for (const r of model.findings) {
            if (r.archivedOn || newKeys.has(r.key) || (r.group !== 'confirmed' && r.importance !== 'mine'))
                continue;
            const level = findingImportance(r.key, r.group, r.importance, model.settings).level;
            if (level === 'low')
                continue;
            rows.push({ key: `find-${r.key}`, kind: 'Finding', what: r.name, pill: r.group === 'confirmed' ? 'Worth acting on' : 'Building', tone: r.group === 'confirmed' ? 'good' : undefined, href: findingHref(r.key), level });
        }
    }
    for (const t of model.tests) {
        if (t.kind !== 'alert' || /done|off/i.test(t.status))
            continue;
        const a = evaluateAlert(t, model.testByDate, today);
        if (a.state !== 'rising' && a.state !== 'maybe')
            continue;
        rows.push({ key: `warn-${t.id}`, kind: 'Early warning', what: t.name, pill: a.state === 'rising' ? 'Rising' : 'Maybe rising', tone: 'warn', href: `#/tests/${t.id}`, level: alertImportance(a.state) });
    }
    // Retests that are due (no longer on the To do list).
    for (const { test: t } of retestsDue(model.tests, today)) {
        rows.push({ key: `retest-${t.id}`, kind: 'Retest due', what: t.name, pill: 'Run again', href: `#/tests/new?again=${t.id}`, level: 'low' });
    }
    // Highest first; new findings and warnings before long-running things at the same level.
    const order = (r) => IMPORTANCE_RANK[r.level] * 10 + (r.kind === 'Early warning' ? 0 : r.kind === 'New finding' ? 1 : r.kind === 'Test running' ? 2 : r.kind === 'Experiment' ? 3 : 4);
    return rows.sort((a, b) => order(a) - order(b));
}
export function LearnList({ rows }) {
    return (_jsx(_Fragment, { children: rows.map((r) => (_jsxs("a", { href: r.href, class: "learn-row imp", style: { color: 'inherit' }, children: [_jsx(ImpBars, { level: r.level, warn: r.tone === 'warn' }), _jsxs("div", { style: { minWidth: 0 }, children: [_jsx("div", { class: "learn-kind", children: r.kind }), _jsx("div", { style: { fontWeight: 600 }, children: r.what })] }), _jsx("span", { class: `status-pill${r.tone === 'good' ? ' good' : r.tone === 'warn' ? ' warn' : ''}`, children: r.pill })] }, r.key))) }));
}
