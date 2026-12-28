import { suppHabitNames } from '../data/store';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { CATEGORIES, READ_WHEN_LABELS, RULE_LABELS, isArchived, newTestId, type ReadWhen, type Rule, type TestDef } from '../data/tests';
import { timeGroups } from '../data/timeSpent';
import { COMING_OUTCOMES, OUTCOMES, VERDICT_LABEL, evaluate, matches, sourceOptions, valueProblem, type Result } from '../calc/testEngine';
import { StatusBar } from '../ui/StatusBar';
import { LineChart } from '../ui/LineChart';
import { shortDate, signed } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { AlertView, AnswerBanner, AnswerText, EffectsTable, alsoEffects, alsoText, EventLines, EventView, HistoryView, cardInfo, historyAnswer, ruleText, sourceLabel } from './testViews';
import { answerFor, otherEffects, pooledConfidence, thenAndNow, type Effect, type ThenNow } from '../calc/answers';
import { FindingDetail, FindingsTab, PairView } from './Findings';
import { SizeHead, TwoChances } from './sizeViews';
import { amountText, sizeText } from '../calc/effect';
import { MAX_ACTIVE_PAIRS } from '../calc/findings';
import { eventsBetween } from '../data/lifeEvents';
import { isWarning } from './Warnings';
import { WhatChanges } from './WhatChanges';
import { ExperimentDetail, ExperimentNew, ExperimentsTab } from './Experiments';

const pillClass = (r: Result) => (r.verdict === 'clear' ? 'strong' : r.verdict === 'leaning' ? 'good' : r.verdict === 'early' ? 'warn' : '');

export function TestsPage({ sub }: { sub?: string }) {
  if (sub === 'new') return <NewTest />;
  if (sub === 'exp-new') return <ExperimentNew />;
  if (sub?.startsWith('exp~')) return <ExperimentDetail id={sub.slice(4)} />;
  if (sub?.startsWith('f~')) return <FindingDetail k={sub.slice(2)} />;
  if (sub?.startsWith('helps~')) return <WhatChanges outcome={decodeURIComponent(sub.slice(6))} />;
  if (sub) return <TestDetail id={sub} />;
  return <TestList />;
}

function bucket(t: TestDef, today: string): 'Active' | 'Planned' | 'Done' | 'Archived' {
  if (isArchived(t)) return 'Archived';
  if (/done|answered/i.test(t.status) || (t.end && t.end < today)) return 'Done';
  if (t.kind === 'planned') return 'Planned';
  if (t.kind === 'alert' || t.kind === 'history') return 'Active';
  if (!t.start || t.start > today) return 'Planned';
  return 'Active';
}

const FOCUS_SECTIONS = [['Active', 'Running'], ['Planned', 'Planned'], ['Done', 'Done'], ['Archived', 'Archived']] as const;

function TestList() {
  const { model } = useApp();
  const [tabSel, setTab] = useState<'Findings' | 'Experiments' | 'Focused tests'>(location.hash.includes('focused') ? 'Focused tests' : location.hash.includes('experiments') ? 'Experiments' : 'Findings');
  const [cat, setCat] = useState('');
  const today = todayIso();
  // Early warnings live on Today and Trends; history questions and combinations sit with Findings.
  const focusedAll = (model?.tests ?? []).filter((t) => !isWarning(t) && t.kind !== 'history' && t.kind !== 'pair');
  const cats = [...new Set(focusedAll.map((t) => t.category || 'Other'))].sort();
  const tests = cat ? focusedAll.filter((t) => (t.category || 'Other') === cat) : focusedAll;
  // Warn when two active tests overlap: one change at a time keeps both readable.
  const active = focusedAll.filter((t) => bucket(t, today) === 'Active' && t.kind === 'compare' && !!t.end && !/always/i.test(t.notes));
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <div class="between">
        <h1>Tests</h1>
        <a class="btn primary" href="#/tests/new"><IconPlus />New test</a>
      </div>
      <StatusBar />
      <div class="seg" role="group" aria-label="Section">
        {(['Findings', 'Experiments', 'Focused tests'] as const).map((f) => <button key={f} aria-pressed={tabSel === f ? 'true' : 'false'} onClick={() => setTab(f)}>{f}</button>)}
      </div>
      {tabSel === 'Findings' && <FindingsTab />}
      {tabSel === 'Experiments' && <ExperimentsTab />}
      {tabSel === 'Focused tests' && <div class="small muted">Things you change on purpose to check a finding. Test days add to what your history already showed, so the % keeps building.</div>}
      {tabSel === 'Focused tests' && cats.length > 1 && (
        <div class="chips" role="group" aria-label="Category">
          {['', ...cats].map((c) => <button key={c || 'all'} class="chip" aria-pressed={cat === c ? 'true' : 'false'} onClick={() => setCat(c)}>{c || 'All'}</button>)}
        </div>
      )}
      {tabSel === 'Focused tests' && active.length > 1 && <div class="alert"><b>Overlap</b><p>{active.length} tests are running at once. One change at a time keeps each result readable.</p></div>}
      {tabSel === 'Focused tests' && !focusedAll.length && <div class="card muted">No focused tests yet. Tap New test, or Make it a focused test on any finding.</div>}
      {tabSel === 'Focused tests' && FOCUS_SECTIONS.map(([b, title]) => {
        const shown = tests.filter((t) => bucket(t, today) === b);
        if (!shown.length) return null;
        return (
          <div class="stack" key={b}>
            <div class="section-label">{title} ({shown.length})</div>
            {shown.map((t) => <FocusedCard key={t.id} t={t} />)}
          </div>
        );
      })}
    </div>
  );
}

// Side effects read every measure over all your history, so they're worked
// out after the list shows, one card at a time, and kept until the data changes.
const alsoCache = new WeakMap<object, Map<string, Effect[]>>();
let alsoQueue: Promise<void> = Promise.resolve();

function useAlso(t: TestDef | null): Effect[] {
  const { model } = useApp();
  const today = todayIso();
  const key = t ? JSON.stringify([t, today]) : '';
  const cached = model && t ? alsoCache.get(model.testByDate)?.get(key) : undefined;
  const [list, setList] = useState<Effect[]>(cached ?? []);
  useEffect(() => {
    if (!model || !t) { setList([]); return; }
    let cache = alsoCache.get(model.testByDate);
    if (!cache) { cache = new Map(); alsoCache.set(model.testByDate, cache); }
    const have = cache.get(key);
    if (have) { setList(have); return; }
    let live = true;
    const store = cache;
    alsoQueue = alsoQueue.then(() => new Promise<void>((done) => setTimeout(() => {
      if (live) {
        const got = alsoEffects(otherEffects(t, model.testByDate, today, model.settings.raw));
        store.set(key, got);
        setList(got);
      }
      done();
    }, 0)));
    return () => { live = false; };
  }, [model, key]);
  return list;
}

function FocusedCard({ t }: { t: TestDef }) {
  const { model } = useApp();
  const today = todayIso();
  const started = t.kind === 'compare' && !!t.start && t.start <= today;
  const alsoList = useAlso(started ? t : null);
  if (!model) return null;
  const a = answerFor(t, model.tests, model.testByDate, sourceLabel, today);
  const tn = t.kind === 'compare' ? thenAndNow(t, model.testByDate, today, model.settings.raw) : null;
  const conf = tn?.confidence ?? null;
  const unit = OUTCOMES.find((o) => o.id === t.outcome)?.unit ?? '';
  const c = t.kind === 'compare' ? null : cardInfo(t, model, today);
  const r = t.kind === 'compare' ? evaluate(t, model.testByDate, today) : null;
  const need = t.daysEachSide || 7;
  const outcome = OUTCOMES.find((o) => o.id === t.outcome)?.label ?? t.outcome;
  const progress = c?.progress ?? (r && r.verdict !== 'not_started' && r.verdict !== 'clear' && r.verdict !== 'leaning' && r.verdict !== 'none' ? { pct: Math.min(1, Math.min(r.test.length, r.comparison.length) / need), label: `${r.test.length} vs ${r.comparison.length} days` } : undefined);
  const pill = c ? { text: c.pill, cls: c.pillClass } : r ? { text: bucket(t, today) === 'Planned' && t.start ? `Starts ${shortDate(t.start)}` : VERDICT_LABEL[r.verdict], cls: pillClass(r) } : null;
  const history = tn?.rows.filter((x) => x.label !== 'This test') ?? [];
  const histConf = history.length ? pooledConfidence(history, (t.better || OUTCOMES.find((o) => o.id === t.outcome)?.better || 'higher') as 'higher' | 'lower') : null;
  return (
    <a class={`card stack test-card ${a.tone}`} href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '6px' }}>
      <div class="finding-main">
        <div class="stack" style={{ gap: '6px', minWidth: 0, flex: 1 }}>
          <div class="between" style={{ alignItems: 'flex-start' }}><b>{t.name}</b>{pill && <span class={`status-pill ${pill.cls}`}>{pill.text}</span>}</div>
          <div class="answer-short"><AnswerText text={a.tone === 'clear' || a.tone === 'lean' || a.tone === 'watch' || a.tone === 'none' ? `<b>${a.short.split(' · ')[0]}</b>${a.short.includes(' · ') ? ` · ${a.short.split(' · ').slice(1).join(' · ')}` : ''}` : a.short} /></div>
          {conf && <SizeHead gap={conf.gap} lo={conf.lo} hi={conf.hi} unit={unit} helps={conf.better === 'test'} small={conf.pNotice < 0.2} />}
          {conf && <TwoChances sure={conf.sure} pNotice={conf.pNotice} notice={conf.notice} unit={unit} gap={conf.gap} helps={conf.better === 'test'} />}
          {histConf && tn?.rows.some((x) => x.label === 'This test') && <div class="small muted">Was {Math.min(99, Math.round(histConf.sure * 100))}% from your history alone</div>}
          <div class="small muted">{c ? c.sub : outcome}</div>
          {alsoList.length > 0 && (
            <div class="also-chips"><span class="small muted">Also:</span>{alsoList.map((e) => <span key={e.id} class={`also-chip ${e.verdict}`}>{alsoText(e)}</span>)}</div>
          )}
          {progress && <div class="row"><div class="progress" style={{ flex: 1 }}><div style={{ width: `${progress.pct * 100}%` }} /></div><span class="small muted">{progress.label}</span></div>}
        </div>
      </div>
    </a>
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
  const back = <a href={t.kind === 'compare' || t.kind === 'event' || t.kind === 'planned' ? '#/tests?focused' : '#/tests'} style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Tests</a>;
  if (t.kind === 'pair') {
    return (
      <div class="page" style={{ maxWidth: '900px' }}>
        {back}
        <h1 style={{ fontSize: '22px' }}>{t.name}</h1>
        <PairView t={t} />
      </div>
    );
  }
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
        {t.kind === 'event' && <ArchiveButton t={t} />}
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
      {back}
      <div>
        <h1 style={{ fontSize: '22px' }}>{t.name}</h1>
        <div class="muted small" style={{ marginTop: '4px' }}>
          Test days: {source} {rule} · vs {t.compare} · outcome: {outcome?.label ?? t.outcome} ({(t.better || outcome?.better) === 'lower' ? 'lower' : 'higher'} is better){t.readWhen ? ` · read ${READ_WHEN_LABELS[t.readWhen as ReadWhen]}` : ''}
        </div>
      </div>
      <AnswerBanner a={answerFor(t, model.tests, model.testByDate, sourceLabel, today)} />
      <ThenNowCard tn={thenAndNow(t, model.testByDate, today, model.settings.raw)} name={t.name} outcome={outcome?.label ?? t.outcome} unit={outcome?.unit ?? ''} />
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
      <ArchiveButton t={t} />
      {t.notes && <div class="small muted">Notes: {t.notes}</div>}
    </div>
  );
}

/** Archive keeps the row and its result; restore puts it back where it was. */
function ArchiveButton({ t }: { t: TestDef }) {
  const { setTestStatus, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const archived = isArchived(t);
  const go = async () => {
    setBusy(true);
    try {
      await setTestStatus(t, archived ? 'Planned' : 'Archived');
      toast(archived ? 'Restored.' : 'Archived. It keeps its result and you can restore it.');
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return <button class="btn" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={go}>{archived ? 'Restore' : 'Archive'}</button>;
}

const READ_TEXT = { clear: 'Clear', leaning: 'Leaning', none: 'No clear gap', few: 'Too few days' } as const;

export function confidenceText(tn: ThenNow | null, name: string): string | null {
  const c = tn?.confidence;
  if (!c) return null;
  if (c.word === 'Low') return `Confidence low: no clear direction yet (${c.days} days)`;
  return `Confidence ${c.word.toLowerCase()}, ${Math.min(99, Math.round(c.sure * 100))}%: ${c.better === 'test' ? lcFirst(name) + ' helps' : 'better without ' + lcFirst(name)}`;
}

/** Earlier years, the last 12 months and this test, pooled: how big, and how sure. */
function ThenNowCard({ tn, name, outcome, unit }: { tn: ThenNow | null; name: string; outcome: string; unit: string }) {
  if (!tn || !tn.rows.length) return null;
  const c = tn.confidence;
  const helps = c?.better === 'test';
  return (
    <div class="card stack">
      <div class="card-title"><h2>What all your data says</h2>{c && <span class={`status-pill ${c.pNotice >= 0.8 ? 'strong' : c.sure >= 0.95 && c.pNotice < 0.2 ? '' : c.sure >= 0.9 ? 'warn' : ''}`}>{c.pNotice >= 0.8 ? 'Worth acting on' : c.sure >= 0.95 && c.pNotice < 0.2 ? 'Real but small' : c.sure >= 0.9 ? 'Building' : 'No clear answer yet'}</span>}</div>
      {c && (
        <>
          <div class="small">{helps ? <>Days with <b>{lcFirst(name)}</b></> : <>Days <b>without {lcFirst(name)}</b></>} on {lcFirst(outcome)}, pooling your history and this test:</div>
          <SizeHead gap={c.gap} lo={c.lo} hi={c.hi} unit={unit} helps={helps} small={c.pNotice < 0.2} />
          <TwoChances sure={c.sure} pNotice={c.pNotice} notice={c.notice} unit={unit} gap={c.gap} helps={helps} />
          <div class="small muted">{c.days} days, worth about {c.worth} separate ones once similar days count less. Smallest change you'd notice: {amountText(c.notice, unit)} (Settings).</div>
        </>
      )}
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Period</th><th class="opt">Dates</th><th class="num">Gap</th><th class="num">Days</th><th class="num opt">Worth</th><th>Read</th></tr></thead>
        <tbody>{tn.rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td><td class="opt muted">{shortDate(r.from)} {r.from.slice(2, 4)} – {shortDate(r.to)} {r.to.slice(2, 4)}</td>
            <td class="num">{sizeText(r.gap, unit)}</td><td class="num">{r.test} vs {r.other}</td><td class="num opt">{r.worth}</td><td>{READ_TEXT[r.read]}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div class="small"><b>Then and now:</b> {tn.line}</div>
      <div class="small muted">Gap is test days minus other days. Each period is read on its own, then all of them are pooled, so new days build on what your history already showed rather than starting from zero. Neighbouring days are alike, so a block of test days counts for less than days mixed at random. Past years weren't a planned test, so other changes can blur them; the test period is the cleanest read.</div>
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
  const sources = useMemo(() => sourceOptions(model ? suppHabitNames(model) : [], [], timeGroups(model?.timeSpent ?? [])), [model]);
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
    andSource: '',
    andRule: '' as Rule | '',
    andValue: '',
  });
  const [saving, setSaving] = useState(false);
  if (!model) return <div class="page"><StatusBar /></div>;
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const src = sources.find((s) => s.id === f.testSource);
  const rules: Rule[] = src?.kind === 'flag' ? ['marked'] : src?.kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked'];
  const rule = rules.includes(f.testRule) ? f.testRule : rules[0];
  const src2 = sources.find((s) => s.id === f.andSource);
  const rules2: Rule[] = src2?.kind === 'flag' ? ['marked'] : src2?.kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked'];
  const rule2 = rules2.includes(f.andRule as Rule) ? (f.andRule as Rule) : rules2[0];
  const pair = !!f.andSource;
  const activePairs = model.tests.filter((t) => t.kind === 'pair' && !isArchived(t)).length;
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
    const wrong = valueProblem(rule, f.testValue) ?? (pair ? valueProblem(rule2, f.andValue) : null);
    if (wrong) return toast(wrong);
    if (pair && activePairs >= MAX_ACTIVE_PAIRS) return toast(`${MAX_ACTIVE_PAIRS} combinations are already being watched. Archive one in Findings first.`);
    setSaving(true);
    try {
      await addTest({
        id: newTestId(model.tests),
        name: f.name.trim(),
        category: f.category,
        kind: pair ? 'pair' : base?.kind ?? 'compare',
        status: pair ? 'Watching' : 'Planned',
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
        retestAfterDays: 0,
        ...(pair ? { andSource: f.andSource, andRule: rule2, andValue: f.andValue, category: 'Combinations', daysEachSide: 15 } : {}),
      });
      toast(pair ? 'Combination saved. It shows under Findings.' : 'Test saved.');
      location.hash = pair ? '#/tests' : '#/tests?focused';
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
        <label class="field">And also (optional, makes it a combination)<select value={f.andSource} onChange={(e) => setF({ ...f, andSource: (e.target as HTMLSelectElement).value, andRule: '' })}><option value="">Nothing else</option>{sources.filter((s) => s.id !== f.testSource).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {pair && (
          <div class="form-grid">
            <label class="field">Rule<select value={rule2} onChange={set('andRule')}>{rules2.map((r) => <option key={r} value={r}>{RULE_LABELS[r]}</option>)}</select></label>
            {rule2 !== 'marked' && <label class="field">{rule2.endsWith('time') ? 'Time (HH:MM)' : 'Value'}<input value={f.andValue} onInput={set('andValue')} inputMode={rule2.endsWith('time') ? 'text' : 'decimal'} /></label>}
          </div>
        )}
        <div class="small muted">{pair ? `A combination is read from all your days as a 2×2: both, each alone, neither. It shows under Findings (${activePairs} of ${MAX_ACTIVE_PAIRS} in use).` : 'Compared with: all other days in the test period, plus your history.'}</div>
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
        <label class="field">Notes<input value={f.notes} onInput={set('notes')} /></label>
      </div>
      <div class="banner">Preview from the last 6 months: {preview.test} days would have counted as test days and {preview.comp} as comparison days.</div>
      <button class="btn primary block" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save test'}</button>
    </div>
  );
}
