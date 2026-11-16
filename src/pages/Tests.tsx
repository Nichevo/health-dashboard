import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { CATEGORIES, READ_WHEN_LABELS, RULE_LABELS, newTestId, type ReadWhen, type Rule, type TestDef } from '../data/tests';
import { COMING_OUTCOMES, OUTCOMES, VERDICT_LABEL, evaluate, matches, sourceOptions, type Result } from '../calc/testEngine';
import { StatusBar } from '../ui/StatusBar';
import { LineChart } from '../ui/LineChart';
import { fmt, shortDate, signed } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { AlertView, AnswerBanner, AnswerText, EffectsTable, EventLines, EventView, HistoryView, Spark, cardInfo, historyAnswer, ruleText, sourceLabel } from './testViews';
import { answerFor, otherEffects, thenAndNow, type ThenNow } from '../calc/answers';
import { eventsBetween } from '../data/lifeEvents';
import { isWarning } from './Warnings';
import { findIdeas, ideaSources, type Idea } from '../calc/ideas';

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
  const [filter, setFilter] = useState<'Active' | 'Ideas' | 'Planned' | 'Done' | 'All'>(location.hash.includes('ideas') ? 'Ideas' : 'Active');
  const today = todayIso();
  // Early warnings aren't experiments: they live on Today and Trends.
  const tests = (model?.tests ?? []).filter((t) => !isWarning(t));
  const shown = tests.filter((t) => filter === 'All' || bucket(t, today) === filter);
  const groups = [...new Set(shown.map((t) => t.category))];
  // Warn when two active tests overlap: one change at a time keeps both readable.
  const active = tests.filter((t) => bucket(t, today) === 'Active' && t.kind === 'compare' && !!t.end && !/always/i.test(t.notes));
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <div class="between">
        <h1>Tests</h1>
        <a class="btn primary" href="#/tests/new"><IconPlus />New test</a>
      </div>
      <StatusBar />
      <div class="seg" role="group" aria-label="Filter">
        {(['Active', 'Ideas', 'Planned', 'Done', 'All'] as const).map((f) => <button key={f} aria-pressed={filter === f ? 'true' : 'false'} onClick={() => setFilter(f)}>{f}</button>)}
      </div>
      {filter === 'Ideas' && <Ideas />}
      {filter !== 'Ideas' && active.length > 1 && <div class="alert"><b>Overlap</b><p>{active.length} tests are running at once. One change at a time keeps each result readable.</p></div>}
      {filter !== 'Ideas' && !shown.length && <div class="card muted">No {filter === 'All' ? '' : filter.toLowerCase() + ' '}tests yet. Tap New test to add one; it's saved as a row in the Tests tab of your sheet.</div>}
      {filter !== 'Ideas' && groups.map((g) => (
        <div class="stack" key={g}>
          <div class="small muted" style={{ fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{g}</div>
          {shown.filter((t) => t.category === g).map((t) => {
            if (!model) return null;
            const a = t.kind === 'history' ? historyAnswer(t, model) : answerFor(t, model.tests, model.testByDate, sourceLabel, today);
            const conf = t.kind === 'compare' ? confidenceText(thenAndNow(t, model.testByDate, today), t.name) : null;
            const c = t.kind === 'compare' ? null : cardInfo(t, model, today);
            const r = t.kind === 'compare' ? evaluate(t, model.testByDate, today) : null;
            const need = t.daysEachSide || 7;
            const outcome = OUTCOMES.find((o) => o.id === t.outcome)?.label ?? t.outcome;
            // The clearest side effect, if any, for the card's last line.
            const also = r && (r.verdict === 'clear' || r.verdict === 'leaning' || r.verdict === 'none') ? otherEffects(t, model.testByDate, today).find((e) => !e.main && e.verdict) : undefined;
            const progress = c?.progress ?? (r && r.verdict !== 'not_started' && r.verdict !== 'clear' && r.verdict !== 'leaning' && r.verdict !== 'none' ? { pct: Math.min(1, Math.min(r.test.length, r.comparison.length) / need), label: `${r.test.length} vs ${r.comparison.length} days` } : undefined);
            const pill = c ? { text: c.pill, cls: c.pillClass } : r ? { text: bucket(t, today) === 'Planned' && t.start ? `Starts ${shortDate(t.start)}` : VERDICT_LABEL[r.verdict], cls: pillClass(r) } : null;
            return (
              <a key={t.id} class={`card stack test-card ${a.tone}`} href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '6px' }}>
                <div class="between"><b>{t.name}</b>{pill && <span class={`status-pill ${pill.cls}`}>{pill.text}</span>}</div>
                <div class="answer-short"><AnswerText text={a.tone === 'clear' || a.tone === 'lean' || a.tone === 'watch' || a.tone === 'none' ? `<b>${a.short.split(' · ')[0]}</b>${a.short.includes(' · ') ? ` · ${a.short.split(' · ').slice(1).join(' · ')}` : ''}` : a.short} /></div>
                {conf && <div class="small conf-line">{conf}</div>}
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

const DISMISS_KEY = 'hd.ideas.dismissed';
function dismissed(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(DISMISS_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}

/** Up to 5 test ideas from the last year of your own data. */
function Ideas() {
  const { model } = useApp();
  const today = todayIso();
  const [hidden, setHidden] = useState(dismissed);
  const ideas = useMemo(() => {
    if (!model) return [];
    const src = ideaSources(model.cols.supplements.map((c) => c.name), model.settings);
    return findIdeas(model.testByDate, src, model.tests, today, 8);
  }, [model, today]);
  if (!model) return null;
  const cut = addDays(today, -90);
  const shown = ideas.filter((i) => !(hidden[i.key] && hidden[i.key] > cut)).slice(0, 5);
  const notNow = (key: string) => {
    const next = { ...hidden, [key]: today };
    setHidden(next);
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* private mode: hide for this visit only */ }
  };
  const dp = (i: Idea) => (Math.abs(i.test) >= 20 ? 0 : 1);
  return (
    <>
      <div class="small muted">Links found in your own last 12 months. Each is only a lead: a test runs it properly, on and off days, so you know it isn't chance.</div>
      {!shown.length && <div class="card muted">No strong links right now. Ideas need at least 15 days with and 15 without a habit, and a gap 2.5 times its uncertainty.</div>}
      {shown.map((i) => {
        const params = new URLSearchParams({ name: i.src.name, source: i.src.source, rule: i.src.rule, value: i.src.value, outcome: i.outcome });
        return (
          <div class="card stack" key={i.key} style={{ gap: '8px' }}>
            <div class="between"><b>{i.src.name}: {lcFirst(i.outcomeLabel)}</b><span class={`status-pill ${i.strength === 'strong' ? 'good' : 'warn'}`}>{i.strength === 'strong' ? 'Strong link' : 'Some link'}</span></div>
            <div>
              On days you {i.src.phrase}, {lcFirst(i.outcomeLabel)} was <b>{fmt(i.test, dp(i), i.unit)}</b> vs <b>{fmt(i.other, dp(i), i.unit)}</b> on other days
              {' '}(<span class={i.better ? 'good' : 'bad'}>{signed(i.gap, dp(i))}, {i.better ? 'better' : 'worse'}</span>).
            </div>
            <div class="small muted">{i.n[0]} vs {i.n[1]} days. Suggested test: 2 weeks on and off, {lcFirst(i.outcomeLabel)}.</div>
            <div class="row">
              <a class="btn primary" href={`#/tests/new?${params.toString()}`}>Try this test</a>
              <button class="btn" onClick={() => notNow(i.key)}>Not now</button>
            </div>
          </div>
        );
      })}
      <div class="banner small">How ideas are found: every habit you log (supplements, exercise, walking, food, drinks, timing) is compared with sleep, HRV, heart rate, stress, weight, ketosis and BP, the same way a test does. Only gaps at least 2.5 times their uncertainty are kept, one per habit, with habits already being tested last. Not now hides an idea for 90 days. Life events you leave out of tests are left out here too.</div>
    </>
  );
}

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function TestDetail({ id }: { id: string }) {
  const { model: full } = useApp();
  const [keepAll, setKeepAll] = useState(false);
  // With the switch off, every day counts, life events included.
  const model = full && keepAll ? { ...full, testByDate: full.byDate } : full;
  const t = model?.tests.find((x) => x.id === id);
  if (!model || !t) return <div class="page"><a href="#/tests">‹ Tests</a><div class="card muted">Test not found.</div></div>;
  const today = todayIso();
  if (t.kind !== 'compare') {
    const View = t.kind === 'event' ? EventView : t.kind === 'alert' ? AlertView : t.kind === 'history' ? HistoryView : null;
    return (
      <div class="page" style={{ maxWidth: '900px' }}>
        <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Tests</a>
        <h1 style={{ fontSize: '22px' }}>{t.name}</h1>
        <AnswerBanner a={t.kind === 'history' ? historyAnswer(t, model) : answerFor(t, model.tests, model.testByDate, sourceLabel, today)} />
        {View ? <View t={t} model={model} /> : <div class="card stack" style={{ gap: '6px' }}><b>{t.status || 'Planned'}</b><span class="muted">{t.notes || 'Nothing to read yet.'}</span></div>}
        {t.kind === 'event' && <EventLines t={t} model={model} />}
        {t.kind !== 'history' && <LeftOut t={t} model={full!} keepAll={keepAll} setKeepAll={setKeepAll} />}
        {t.notes && View && <div class="small muted">Notes: {t.notes}</div>}
      </div>
    );
  }
  const outcome = OUTCOMES.find((o) => o.id === t.outcome);
  const r = evaluate(t, model.testByDate, today);
  const rounds = model.tests.filter((x) => x.name === t.name).sort((a, b) => a.round - b.round).map((x) => ({ t: x, r: evaluate(x, model.testByDate, today) }));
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
      <AnswerBanner a={answerFor(t, model.tests, model.testByDate, sourceLabel, today)} />
      <ThenNowCard tn={thenAndNow(t, model.testByDate, today)} name={t.name} outcome={outcome?.label ?? t.outcome} unit={outcome?.unit ?? ''} />
      <LeftOut t={t} model={full!} keepAll={keepAll} setKeepAll={setKeepAll} />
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
      {t.notes && <div class="small muted">Notes: {t.notes}</div>}
    </div>
  );
}

const READ_TEXT = { clear: 'Clear', leaning: 'Leaning', none: 'No clear gap', few: 'Too few days' } as const;

export function confidenceText(tn: ThenNow | null, name: string): string | null {
  const c = tn?.confidence;
  if (!c) return null;
  if (c.word === 'Low') return `Confidence low: no clear direction yet (${c.days} days)`;
  return `Confidence ${c.word.toLowerCase()}, ${Math.round(c.sure * 100)}%: ${c.better === 'test' ? lcFirst(name) + ' helps' : 'better without ' + lcFirst(name)}`;
}

/** Earlier years, the last 12 months and this test, pooled into one confidence figure. */
function ThenNowCard({ tn, name, outcome, unit }: { tn: ThenNow | null; name: string; outcome: string; unit: string }) {
  if (!tn || !tn.rows.length) return null;
  const c = tn.confidence;
  const dp = Math.max(...tn.rows.map((r) => Math.abs(r.gap ?? 0))) >= 20 ? 0 : 1;
  return (
    <div class="card">
      <div class="card-title"><h2>What all your data says</h2>{c && <span class={`status-pill ${c.word === 'Very high' || c.word === 'High' ? 'strong' : c.word === 'Good' ? 'good' : c.word === 'Some' ? 'warn' : ''}`}>Confidence: {c.word}</span>}</div>
      {c && (
        <div class="conf">
          <div class="conf-bar" aria-hidden="true"><i style={{ width: `${Math.round(((c.sure - 0.5) / 0.5) * 100)}%` }} /></div>
          <div>
            <b>{Math.round(c.sure * 100)}% sure</b> that {c.better === 'test' ? <>days with <b>{lcFirst(name)}</b> do better</> : <>you do better <b>without {lcFirst(name)}</b></>} on {lcFirst(outcome)}, pooling {c.days} days from your history and this test.
          </div>
        </div>
      )}
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Period</th><th class="opt">Dates</th><th class="num">Gap</th><th class="num">Days</th><th>Read</th></tr></thead>
        <tbody>{tn.rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td><td class="opt muted">{shortDate(r.from)} {r.from.slice(2, 4)} – {shortDate(r.to)} {r.to.slice(2, 4)}</td>
            <td class="num">{signed(r.gap, dp)}{unit && r.gap != null ? ` ${unit}` : ''}</td><td class="num">{r.test} vs {r.other}</td><td>{READ_TEXT[r.read]}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div class="small"><b>Then and now:</b> {tn.line}</div>
      <div class="small muted">Gap is test days minus other days. Each period is read on its own, then all of them are pooled, so new days build on what your history already showed rather than starting from zero. 50% means no idea, 95%+ is a firm answer. Past years weren't a planned test, so other changes can blur them; the test period is the cleanest read.</div>
    </div>
  );
}

/** Life events left out of this test's period, with a switch to put them back. */
function LeftOut({ t, model, keepAll, setKeepAll }: { t: TestDef; model: NonNullable<ReturnType<typeof useApp>['model']>; keepAll: boolean; setKeepAll: (v: boolean) => void }) {
  const today = todayIso();
  const from = t.kind === 'alert' ? addDays(today, -55) : t.start;
  if (!from) return null;
  const to = t.end && t.end < today ? t.end : today;
  const evs = eventsBetween(model.lifeEvents, from, to, today).filter((e) => e.leaveOut);
  if (!evs.length) return null;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (model.leftOut.has(d)) n++;
  return (
    <div class="card">
      <h2>Days left out of this test</h2>
      <ul class="plain">
        {evs.map((e) => <li key={e.row}><span class={`ev-dot ${e.kind.toLowerCase()}`} /> <b>{e.kind}</b> <span class="muted">· {shortDate(e.from)}{e.to !== e.from ? ` – ${e.to ? shortDate(e.to) : 'now'}` : ''}{e.note ? ` · ${e.note}` : ''}</span></li>)}
      </ul>
      <label class="switch-row">
        <input type="checkbox" role="switch" checked={!keepAll} onChange={(e) => setKeepAll(!(e.target as HTMLInputElement).checked)} />
        Leave these {n} {n === 1 ? 'day' : 'days'} out
      </label>
      <div class="small muted">Turn it off to see the answer with every day in. Which kinds are left out is set per event in Log.</div>
    </div>
  );
}

function NewTest() {
  const { model, addTest, toast } = useApp();
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const againId = q.get('again');
  const base = model?.tests.find((x) => x.id === againId);
  const today = todayIso();
  const sources = useMemo(() => sourceOptions(model?.cols.supplements.map((c) => c.name) ?? []), [model]);
  const [f, setF] = useState({
    name: base?.name ?? q.get('name') ?? '',
    category: base?.category ?? CATEGORIES[0],
    testSource: base?.testSource ?? q.get('source') ?? sources[0]?.id ?? '',
    testRule: (base?.testRule || q.get('rule') || 'marked') as Rule,
    testValue: base?.testValue ?? q.get('value') ?? '',
    outcome: base?.outcome ?? q.get('outcome') ?? OUTCOMES[0].id,
    readWhen: (base?.readWhen || 'next_morning') as ReadWhen,
    better: (base?.better || '') as TestDef['better'],
    start: base ? today : addDays(today, 1),
    end: q.get('outcome') && !base ? addDays(today, 14) : '',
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
        {COMING_OUTCOMES.length > 0 && <div class="small muted">Coming later: {COMING_OUTCOMES.join(', ')}.</div>}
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
