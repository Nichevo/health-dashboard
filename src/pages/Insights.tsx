import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { StatusBar } from '../ui/StatusBar';
import { TOPICS } from './Trends';
import { IconPlus } from '../ui/icons';
import { endOf, progress } from '../calc/experiments';
import { evaluate, VERDICT_LABEL, type Verdict } from '../calc/testEngine';
import { evaluateAlert } from '../calc/testKinds';
import { findingHref } from './Findings';
import { findingNews } from './useFindings';
import { topicSummary } from '../calc/insightSummary';

// The Insights tab: what's new first (new findings and warnings on the rise),
// then every Trends topic with a one-line summary, then running tests and the
// Tests lists in one card.

const RUNNING_SHOWN = 3;
/** Clearest answers first. */
const VERDICT_ORDER: Record<Verdict, number> = { clear: 0, leaning: 1, early: 2, none: 3, collecting: 4, not_started: 5 };

interface Row { key: string; kind: string; what: string; pill: string; tone?: 'good' | 'warn'; href: string }

function NewForYou({ model, today }: { model: Model; today: string }) {
  const rows: Row[] = findingNews(model, today).map((r) => ({
    key: `find-${r.key}`, kind: 'New finding', what: r.name, pill: r.group === 'confirmed' ? 'Worth acting on' : 'Faded', tone: r.group === 'confirmed' ? 'good' : undefined, href: findingHref(r.key),
  }));
  for (const t of model.tests) {
    if (t.kind !== 'alert' || /done|off/i.test(t.status)) continue;
    const a = evaluateAlert(t, model.testByDate, today);
    if (a.state === 'rising' || a.state === 'maybe') rows.push({ key: `warn-${t.id}`, kind: 'Early warning', what: t.name, pill: a.state === 'rising' ? 'Rising' : 'Maybe rising', tone: 'warn', href: `#/tests/${t.id}` });
  }
  if (!rows.length) return null;
  return (
    <>
      <div class="section-label">New for you</div>
      <div class="card learn"><Rows rows={rows} /></div>
    </>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows.map((r) => (
        <a key={r.key} href={r.href} class="learn-row" style={{ color: 'inherit' }}>
          <div style={{ minWidth: 0 }}><div class="learn-kind">{r.kind}</div><div style={{ fontWeight: 600 }}>{r.what}</div></div>
          <span class={`status-pill${r.tone === 'good' ? ' good' : r.tone === 'warn' ? ' warn' : ''}`}>{r.pill}</span>
        </a>
      ))}
    </>
  );
}

function TestsCard({ model, today }: { model: Model; today: string }) {
  const [all, setAll] = useState(false);
  const { exps, tests } = useMemo(() => {
    const exps: Row[] = [];
    for (const e of model.experiments) {
      if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today) continue;
      const p = progress(e, model.byDate, today);
      exps.push({ key: `exp-${e.id}`, kind: 'Experiment', what: e.name, pill: `Day ${Math.min(p.days + 1, p.total)} of ${p.total}`, href: `#/tests/exp~${e.id}` });
    }
    const tests: (Row & { order: number })[] = [];
    for (const t of model.tests) {
      if (t.kind !== 'compare' || !t.start || t.start > today || (t.end && t.end < addDays(today, -7))) continue;
      const r = evaluate(t, model.testByDate, today);
      tests.push({ key: `test-${t.id}`, kind: 'Test', what: t.name, pill: `${VERDICT_LABEL[r.verdict]} · ${r.test.length} vs ${r.comparison.length}`, tone: r.verdict === 'clear' ? 'good' : undefined, href: `#/tests/${t.id}`, order: VERDICT_ORDER[r.verdict] ?? 9 });
    }
    tests.sort((a, b) => a.order - b.order);
    return { exps, tests };
  }, [model, today]);
  const findings = model.findings.filter((r) => !r.archivedOn).length;
  const summary = [exps.length && `${exps.length} experiment${exps.length === 1 ? '' : 's'}`, tests.length && `${tests.length} test${tests.length === 1 ? '' : 's'} running`].filter(Boolean).join(', ') || 'Nothing running';
  const shown = all ? tests : tests.slice(0, RUNNING_SHOWN);
  return (
    <>
      <div class="section-label">Tests</div>
      <div class="card learn">
        <div class="card-title" style={{ marginTop: '6px' }}><h2 style={{ fontSize: '15px' }}>{summary}</h2><a class="btn small-btn" href="#/tests/new"><IconPlus />New test</a></div>
        <Rows rows={[...exps, ...shown]} />
        {tests.length > RUNNING_SHOWN && (
          <button type="button" class="link-btn" style={{ padding: '10px 0', fontWeight: 600 }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${tests.length} running ›`}</button>
        )}
        <a class="ex-move" href="#/tests"><b style={{ flex: 1 }}>Findings</b><span class="small muted">{findings ? `${findings} · ` : ''}from your history ›</span></a>
        <a class="ex-move" href="#/tests?experiments"><b style={{ flex: 1 }}>Experiments</b><span class="small muted">planned on and off days ›</span></a>
        <a class="ex-move" href="#/tests?focused"><b style={{ flex: 1 }}>Focused tests</b><span class="small muted">things you change on purpose ›</span></a>
      </div>
    </>
  );
}

export function InsightsPage() {
  const { model } = useApp();
  const today = todayIso();
  const groups = ['Body', 'Food'] as const;
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <h1>Insights</h1>
      <StatusBar />
      {model && <NewForYou model={model} today={today} />}
      {groups.map((g) => (
        <div key={g} class="stack" style={{ gap: '8px' }}>
          <div class="section-label">{g}</div>
          <div class="insight-grid">
            {TOPICS.filter((t) => t.group === g).map((t) => {
              const sum = model ? topicSummary(model, t.id, today) : null;
              return (
                <a key={t.id} class="insight-tile" href={`#/trends/${t.id}`}>
                  <span>{t.label}</span>
                  {sum && <span class="insight-sum">{sum}</span>}
                </a>
              );
            })}
          </div>
        </div>
      ))}
      {model && <TestsCard model={model} today={today} />}
    </div>
  );
}
