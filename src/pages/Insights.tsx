import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { StatusBar } from '../ui/StatusBar';
import { TOPICS } from './Trends';
import { IconPlus } from '../ui/icons';
import { endOf, progress } from '../calc/experiments';
import { evaluate, VERDICT_LABEL, type Verdict } from '../calc/testEngine';
import { LearnList, learnRows } from './learnRows';
import { topicSummary } from '../calc/insightSummary';
import { WhatsNewCard } from './WhatsNew';
import { SlowChangesCard } from './SlowChanges';

// The Insights tab: what's new first (new findings and warnings on the rise),
// then every Trends topic with a one-line summary, then running tests and the
// Tests lists in one card.

const RUNNING_SHOWN = 3;
/** Clearest answers first. */
const VERDICT_ORDER: Record<Verdict, number> = { clear: 0, leaning: 1, early: 2, none: 3, collecting: 4, not_started: 5 };

interface Row { key: string; kind: string; what: string; pill: string; tone?: 'good' | 'warn'; href: string }

const WORTH_SHOWN = 3;

/** The few things most worth knowing, highest importance first. */
function WorthKnowing({ model, today }: { model: Model; today: string }) {
  const rows = learnRows(model, today, { allFindings: true });
  if (!rows.length) return null;
  const top = rows.slice(0, WORTH_SHOWN);
  const more = rows.length - top.length;
  return (
    <div class="card learn">
      <div class="between" style={{ padding: '6px 0 2px' }}><b>Worth knowing</b><span class="small muted">top {top.length} by importance</span></div>
      <LearnList rows={top} />
      {more > 0 && <a class="small" href="#/tests" style={{ fontWeight: 600, padding: '10px 0 2px', display: 'block' }}>{more} more, lower importance ›</a>}
    </div>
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
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const running = model ? model.experiments.filter((e) => !/done|stopped/i.test(e.status) && e.start <= today && endOf(e) >= today).length + model.tests.filter((t) => t.kind === 'compare' && t.start && t.start <= today && !(t.end && t.end < today)).length : 0;
  const findings = model ? model.findings.filter((r) => !r.archivedOn && r.group === 'confirmed').length : 0;
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <h1>Insights</h1>
      <StatusBar />
      <nav class="insights-top" aria-label="Insights sections">
        <a href="#/insights" onClick={(e) => { e.preventDefault(); jump('ins-body'); }}><b>Body</b><span>weight, sleep, heart…</span></a>
        <a href="#/insights" onClick={(e) => { e.preventDefault(); jump('ins-food'); }}><b>Food</b><span>carbs, fasting, drinks…</span></a>
        <a href={`#/day/${today}`}><b>Day</b><span>one day, hour by hour</span></a>
        <a href="#/explore"><b>Explore</b><span>compare any two</span></a>
        <a href="#/targets"><b>Targets</b><span>this year, and rewards</span></a>
        <a href="#/reviews/month"><b>Reviews</b><span>week, month, quarter, year</span></a>
        <a href="#/tests"><b>Tests</b><span>{running ? `${running} running · ` : ''}{findings} worth acting on</span></a>
      </nav>
      <WhatsNewCard today={today} />
      {model && <WorthKnowing model={model} today={today} />}
      {model && <SlowChangesCard model={model} />}
      {groups.map((g) => (
        <div key={g} id={g === 'Body' ? 'ins-body' : 'ins-food'} class="stack" style={{ gap: '8px', scrollMarginTop: '16px' }}>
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
