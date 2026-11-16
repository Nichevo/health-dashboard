import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { CATEGORIES, READ_WHEN_LABELS, RULE_LABELS, newTestId, type ReadWhen, type Rule, type TestDef } from '../data/tests';
import { COMING_OUTCOMES, OUTCOMES, VERDICT_LABEL, evaluate, matches, sourceOptions, type Result } from '../calc/testEngine';
import { StatusBar } from '../ui/StatusBar';
import { LineChart } from '../ui/LineChart';
import { shortDate, signed } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { retestsDue } from '../calc/testKinds';
import { AlertView, AnswerBanner, AnswerText, EffectsTable, EventLines, EventView, HistoryView, Spark, cardInfo, ruleText, sourceLabel } from './testViews';
import { answerFor, otherEffects } from '../calc/answers';

const pillClass = (r: Result) => (r.verdict === 'clear' ? 'strong' : r.verdict === 'leaning' ? 'good' : r.verdict === 'early' ? 'warn' : '');

export function TestsPage({ sub }: { sub?: string }) {
  if (sub === 'new') return <NewTest />;
  if (sub) return <TestDetail id={sub} />;
  return <TestList />;
}

function bucket(t: TestDef, today: string): 'Active' | 'Planned' | 'Done' {
  if (/done|answered/i.test(t.status) || (t.end && t.end < today)) return 'Done';
  if (t.kind === 'planned') return 'Planned';
  if (t.kind === 'alert' || t.kind === 'history') return 'Active';
  if (!t.start || t.start > today) return 'Planned';
  return 'Active';
}

function TestList() {
  const { model } = useApp();
  const [filter, setFilter] = useState<'Active' | 'Planned' | 'Done' | 'All'>('Active');
  const today = todayIso();
  const tests = model?.tests ?? [];
  const shown = tests.filter((t) => filter === 'All' || bucket(t, today) === filter);
  const groups = [...new Set(shown.map((t) => t.category))];
  // Warn when two active tests overlap: one change at a time keeps both readable.
  const active = tests.filter((t) => bucket(t, today) === 'Active' && t.kind === 'compare' && !!t.end && !/always/i.test(t.notes));
  const retests = filter === 'Active' || filter === 'All' ? retestsDue(tests, today) : [];
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <div class="between">
        <h1>Tests</h1>
        <a class="btn primary" href="#/tests/new"><IconPlus />New test</a>
      </div>
      <StatusBar />
      <div class="seg" role="group" aria-label="Filter">
        {(['Active', 'Planned', 'Done', 'All'] as const).map((f) => <button key={f} aria-pressed={filter === f ? 'true' : 'false'} onClick={() => setFilter(f)}>{f}</button>)}
      </div>
      {retests.map(({ test: t, dueSince }) => (
        <div class="banner stack" key={`re-${t.id}`} style={{ gap: '6px' }}>
          <b>Time to retest: {t.name}</b>
          <span>Round {t.round} ended {shortDate(t.end)}; you asked to check again after {t.retestAfterDays} days (due {shortDate(dueSince)}).</span>
          <a class="btn" href={`#/tests/new?again=${t.id}`} style={{ alignSelf: 'flex-start' }}>Start round {t.round + 1}</a>
        </div>
      ))}
      {active.length > 1 && <div class="alert"><b>Overlap</b><p>{active.length} tests are running at once. One change at a time keeps each result readable.</p></div>}
      {!shown.length && <div class="card muted">No {filter === 'All' ? '' : filter.toLowerCase() + ' '}tests yet. Tap New test to add one; it's saved as a row in the Tests tab of your sheet.</div>}
      {groups.map((g) => (
        <div class="stack" key={g}>
          <div class="small muted" style={{ fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{g}</div>
          {shown.filter((t) => t.category === g).map((t) => {
            if (!model) return null;
            const a = answerFor(t, model.tests, model.byDate, sourceLabel, today);
            const c = t.kind === 'compare' ? null : cardInfo(t, model, today);
            const r = t.kind === 'compare' ? evaluate(t, model.byDate, today) : null;
            const need = t.daysEachSide || 7;
            const outcome = OUTCOMES.find((o) => o.id === t.outcome)?.label ?? t.outcome;
            // The clearest side effect, if any, for the card's last line.
            const also = r && (r.verdict === 'clear' || r.verdict === 'leaning' || r.verdict === 'none') ? otherEffects(t, model.byDate, today).find((e) => !e.main && e.verdict) : undefined;
            const progress = c?.progress ?? (r && r.verdict !== 'not_started' && r.verdict !== 'clear' && r.verdict !== 'leaning' && r.verdict !== 'none' ? { pct: Math.min(1, Math.min(r.test.length, r.comparison.length) / need), label: `${r.test.length} vs ${r.comparison.length} days` } : undefined);
            const pill = c ? { text: c.pill, cls: c.pillClass } : r ? { text: bucket(t, today) === 'Planned' && t.start ? `Starts ${shortDate(t.start)}` : VERDICT_LABEL[r.verdict], cls: pillClass(r) } : null;
            return (
              <a key={t.id} class={`card stack test-card ${a.tone}`} href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '6px' }}>
                <div class="between"><b>{t.name}</b>{pill && <span class={`status-pill ${pill.cls}`}>{pill.text}</span>}</div>
                <div class="answer-short"><AnswerText text={a.tone === 'clear' || a.tone === 'lean' || a.tone === 'watch' || a.tone === 'none' ? `<b>${a.short.split(' · ')[0]}</b>${a.short.includes(' · ') ? ` · ${a.short.split(' · ').slice(1).join(' · ')}` : ''}` : a.short} /></div>
                {t.kind === 'alert' ? (
                  <div class="between"><span class="small muted">{c?.sub}</span><Spark t={t} model={model} /></div>
                ) : (
                  <div class="small muted">{also ? `Also: ${also.label.toLowerCase()} ${also.verdict === 'better' ? 'better' : 'worse'} (${signed(also.gap, 1)})` : c ? c.sub : `${outcome}${t.round > 1 ? ` · Round ${t.round}` : ''}`}</div>
                )}
                {progress && <div class="row"><div class="progress" style={{ flex: 1 }}><div style={{ width: `${progress.pct * 100}%` }} /></div><span class="small muted">{progress.label}</span></div>}
              </a>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function TestDetail({ id }: { id: string }) {
  const { model } = useApp();
  const t = model?.tests.find((x) => x.id === id);
  if (!model || !t) return <div class="page"><a href="#/tests">‹ Tests</a><div class="card muted">Test not found.</div></div>;
  const today = todayIso();
  if (t.kind !== 'compare') {
    const View = t.kind === 'event' ? EventView : t.kind === 'alert' ? AlertView : t.kind === 'history' ? HistoryView : null;
    return (
      <div class="page" style={{ maxWidth: '900px' }}>
        <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Tests</a>
        <h1 style={{ fontSize: '22px' }}>{t.name}</h1>
        {t.kind !== 'history' && <AnswerBanner a={answerFor(t, model.tests, model.byDate, sourceLabel, today)} />}
        {View ? <View t={t} model={model} /> : <div class="card stack" style={{ gap: '6px' }}><b>{t.status || 'Planned'}</b><span class="muted">{t.notes || 'Nothing to read yet.'}</span></div>}
        {t.kind === 'event' && <EventLines t={t} model={model} />}
        {t.kind === 'event' && <a class="btn" href={`#/tests/new?again=${t.id}`}>Run another round</a>}
        {t.notes && View && <div class="small muted">Notes: {t.notes}</div>}
      </div>
    );
  }
  const outcome = OUTCOMES.find((o) => o.id === t.outcome);
  const r = evaluate(t, model.byDate, today);
  const rounds = model.tests.filter((x) => x.name === t.name).sort((a, b) => a.round - b.round).map((x) => ({ t: x, r: evaluate(x, model.byDate, today) }));
  const rule = ruleText(t);
  const source = sourceLabel(t.testSource);
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Tests</a>
      <div>
        <h1 style={{ fontSize: '22px' }}>{t.name}</h1>
        <div class="muted small" style={{ marginTop: '4px' }}>
          Test days: {source} {rule} · vs {t.compare} · outcome: {outcome?.label ?? t.outcome} ({(t.better || outcome?.better) === 'lower' ? 'lower' : 'higher'} is better){t.readWhen ? ` · read ${READ_WHEN_LABELS[t.readWhen as ReadWhen]}` : ''}
        </div>
      </div>
      <AnswerBanner a={answerFor(t, model.tests, model.byDate, sourceLabel, today)} />
      <EffectsTable t={t} model={model} />
      {r.running.length > 1 && (
        <div class="card">
          <h2>How the answer firmed up</h2>
          <div class="small muted">Gap between test and comparison days as days were added</div>
          <LineChart label="Running gap between test and comparison days" points={r.running.flatMap((p) => [{ date: p.date, line: p.gap, dot: null }])} goal={0} format={(n) => n.toFixed(2)} height={170} />
          <div class="small muted">Dashed line = no difference. Latest likely range: {signed(r.running[r.running.length - 1].lo, 2)} to {signed(r.running[r.running.length - 1].hi, 2)}.</div>
        </div>
      )}
      {rounds.length > 1 && (
        <div class="card">
          <h2>Your response over time</h2>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Round</th><th>Started</th><th>Gap</th><th>Days</th><th>Result</th></tr></thead>
            <tbody>{rounds.map(({ t: x, r: rr }) => (
              <tr key={x.id}><td>{x.round}</td><td>{shortDate(x.start)}</td><td>{signed(rr.gap, 2)}</td><td>{rr.test.length} vs {rr.comparison.length}</td><td>{VERDICT_LABEL[rr.verdict]}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
      <a class="btn" href={`#/tests/new?again=${t.id}`}>Run another round</a>
      {t.notes && <div class="small muted">Notes: {t.notes}</div>}
    </div>
  );
}

function NewTest() {
  const { model, addTest, toast } = useApp();
  const againId = new URLSearchParams(location.hash.split('?')[1] ?? '').get('again');
  const base = model?.tests.find((x) => x.id === againId);
  const today = todayIso();
  const sources = useMemo(() => sourceOptions(model?.cols.supplements.map((c) => c.name) ?? []), [model]);
  const [f, setF] = useState({
    name: base?.name ?? '',
    category: base?.category ?? CATEGORIES[0],
    testSource: base?.testSource ?? sources[0]?.id ?? '',
    testRule: (base?.testRule || 'marked') as Rule,
    testValue: base?.testValue ?? '',
    outcome: base?.outcome ?? OUTCOMES[0].id,
    readWhen: (base?.readWhen || 'next_morning') as ReadWhen,
    better: (base?.better || '') as TestDef['better'],
    start: base ? today : addDays(today, 1),
    end: '',
    daysEachSide: String(base?.daysEachSide ?? 7),
    notes: '',
    retest: String(base?.retestAfterDays || ''),
  });
  const [saving, setSaving] = useState(false);
  if (!model) return <div class="page"><StatusBar /></div>;
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const src = sources.find((s) => s.id === f.testSource);
  const rules: Rule[] = src?.kind === 'flag' ? ['marked'] : src?.kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked'];
  const rule = rules.includes(f.testRule) ? f.testRule : rules[0];
  const preview = model.days.filter((d) => d.date >= addDays(today, -180)).reduce(
    (acc, d) => {
      const m = matches(d, f.testSource, rule, f.testValue);
      if (m === true) acc.test++;
      else if (m === false) acc.comp++;
      return acc;
    },
    { test: 0, comp: 0 },
  );

  const save = async () => {
    if (!f.name.trim()) return toast('Give the test a name.');
    setSaving(true);
    try {
      await addTest({
        id: newTestId(model.tests),
        name: f.name.trim(),
        category: f.category,
        kind: base?.kind ?? 'compare',
        status: 'Planned',
        round: base ? Math.max(...model.tests.filter((x) => x.name === base.name).map((x) => x.round)) + 1 : 1,
        testSource: f.testSource,
        testRule: rule,
        testValue: f.testValue,
        compare: base?.compare ?? 'all other days',
        outcome: f.outcome,
        readWhen: f.readWhen,
        better: f.better,
        start: f.start,
        end: f.end || undefined,
        daysEachSide: Number(f.daysEachSide) || 7,
        notes: f.notes,
        retestAfterDays: Number(f.retest) || 0,
      });
      toast('Test saved to your sheet.');
      location.hash = '#/tests';
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Tests</a>
      <h1>{base ? `New round: ${base.name}` : 'Add a test'}</h1>
      <div class="card stack">
        <label class="field">Name<input value={f.name} onInput={set('name')} /></label>
        <label class="field">Category<select value={f.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <div class="card stack">
        <div class="section-label">1. What counts as a test day?</div>
        <div class="form-grid">
          <label class="field">Data<select value={f.testSource} onChange={(e) => setF({ ...f, testSource: (e.target as HTMLSelectElement).value, testRule: '' as Rule })}>{sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label class="field">Rule<select value={rule} onChange={set('testRule')}>{rules.map((r) => <option key={r} value={r}>{RULE_LABELS[r]}</option>)}</select></label>
          {rule !== 'marked' && <label class="field" style={{ gridColumn: '1 / -1' }}>{rule.endsWith('time') ? 'Time (HH:MM)' : 'Value'}<input value={f.testValue} onInput={set('testValue')} inputMode={rule.endsWith('time') ? 'text' : 'decimal'} /></label>}
        </div>
        <div class="small muted">Compared with: all other days in the test period.</div>
      </div>
      <div class="card stack">
        <div class="section-label">2. What should change?</div>
        <div class="form-grid">
          <label class="field">Outcome<select value={f.outcome} onChange={set('outcome')}>{OUTCOMES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <label class="field">Better is<select value={f.better} onChange={set('better')}><option value="">Default for this outcome</option><option value="higher">Higher</option><option value="lower">Lower</option></select></label>
        </div>
        <div class="small muted">Coming later: {COMING_OUTCOMES.join(', ')}.</div>
      </div>
      <div class="card stack">
        <div class="section-label">3. When</div>
        <div class="form-grid three">
          <label class="field">Start<input type="date" value={f.start} onInput={set('start')} /></label>
          <label class="field">End (optional)<input type="date" value={f.end} onInput={set('end')} /></label>
          <label class="field">Days each side<input inputMode="numeric" value={f.daysEachSide} onInput={set('daysEachSide')} /></label>
        </div>
        <label class="field">Remind me to run it again after (days, optional)<input inputMode="numeric" value={f.retest} onInput={set('retest')} placeholder="e.g. 90" /></label>
        <label class="field">Notes<input value={f.notes} onInput={set('notes')} /></label>
      </div>
      <div class="banner">Preview from the last 6 months: {preview.test} days would have counted as test days and {preview.comp} as comparison days.</div>
      <button class="btn primary block" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save test'}</button>
    </div>
  );
}
