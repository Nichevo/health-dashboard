import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived, newTestId, type TestDef } from '../data/tests';
import type { FindingRecord } from '../data/findings';
import { KIND_LABEL, MAX_ACTIVE_PAIRS, buildUpWeeks, confounder, habitEffects, habitKey, kindOfKey, prepare, readPair, starterPairs, suggestPairs, type Effect, type Finding, type FindingKind, type Habit } from '../calc/findings';
import { HABIT_CATS, MEASURE_CATS, habitCat, keyParts, measureCat } from '../calc/categories';
import { OUTCOMES } from '../calc/testEngine';
import { fmt, shortDate, signed } from '../ui/format';
import { AnswerText, historyAnswer, sourceLabel } from './testViews';
import { findingName, habitsFor, useFindings } from './useFindings';

// The Findings tab: natural tests the app runs by itself, combinations you
// watch, history questions, and an archive where nothing is lost.

/** Lower-cases the first letter, but leaves short forms like HRV alone. */
const lc = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** Never shows 100%: there's always some doubt. */
const pctText = (sure: number) => `${Math.min(99, Math.round(sure * 100))}%`;
const GROUP_LABEL = { confirmed: 'Confirmed', building: 'Building', faded: 'Faded', focus: 'Needs a focused test' } as const;
const GROUP_PILL = { confirmed: 'strong', building: 'warn', faded: '', focus: '' } as const;
const CHANGE_TEXT = { same: 'same as earlier years', stronger: 'stronger lately', weaker: 'weaker lately', reversed: 'flipped lately' } as const;

export function confTone(sure: number) {
  return sure >= 0.99 ? 'c-high' : sure >= 0.95 ? 'c-good' : sure >= 0.8 ? 'c-some' : 'c-low';
}

export function BigPct({ sure, label = 'sure' }: { sure: number | null; label?: string }) {
  return (
    <div class={`big-pct ${sure != null ? confTone(sure) : 'c-low'}`} aria-label={sure != null ? `${pctText(sure)} sure` : 'not enough days'}>
      <div class="n">{sure != null ? pctText(sure) : '–'}</div>
      <div class="l">{label}</div>
    </div>
  );
}

export function ConfBar({ sure }: { sure: number }) {
  return <div class="conf-bar" aria-hidden="true"><i class={confTone(sure)} style={{ width: `${Math.max(2, Math.round(((sure - 0.5) / 0.5) * 100))}%` }} /></div>;
}

const dpFor = (f: Pick<Finding, 'testMean' | 'otherMean'>) => (Math.abs(f.testMean ?? 0) >= 20 || Math.abs(f.otherMean ?? 0) >= 20 ? 0 : f.testMean != null && Math.abs(f.testMean) < 2 ? 2 : 1);

/** "Sleep score 81 vs 77 on other days, trend-adjusted +4". */
export function findingLine(f: Finding): string {
  if (f.group === 'focus') return f.reason ?? '';
  const dp = dpFor(f);
  const u = f.unit ? ` ${f.unit}` : '';
  if (f.kind === 'buildup') return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> while doing it regularly vs <b>${fmt(f.otherMean, dp)}${u}</b> while not, around ${f.eras.length} ${f.eras.length === 1 ? 'start or stop' : 'starts and stops'} (gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
  return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> on those days vs <b>${fmt(f.otherMean, dp)}${u}</b> on others (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
}

/** New test, filled in from a finding. */
export function focusLink(h: Habit, outcome: string): string {
  const q = new URLSearchParams({ name: h.name, source: h.source, rule: h.rule, value: h.value, outcome });
  return `#/tests/new?${q.toString()}`;
}

export const findingHref = (key: string) => `#/tests/f~${encodeURIComponent(key)}`;

/** "Also: better hours asleep (97%), worse ketosis (96%)" for the same habit's other findings. */
function alsoText(also: Finding[]): string {
  return also.slice(0, 3).map((x) => `${x.helps ? 'better' : 'worse'} ${lc(x.outcomeLabel)} (${pctText(x.sure)})`).join(', ') + (also.length > 3 ? `, +${also.length - 3} more` : '');
}

function FindingCard({ f, onArchive, also = [] }: { f: Finding; onArchive: (f: Finding) => void; also?: Finding[] }) {
  const focus = f.group === 'focus';
  return (
    <div class="card stack finding-card" style={{ gap: '6px' }}>
      <a href={findingHref(f.key)} class="finding-main" style={{ color: 'inherit' }}>
        <BigPct sure={focus ? null : f.sure} label={focus ? "can't tell" : 'sure'} />
        <div class="stack" style={{ gap: '6px', minWidth: 0, flex: 1 }}>
          <div class={`kind-tag k-${f.kind}`}>{KIND_LABEL[f.kind]}</div>
          <div class="between" style={{ alignItems: 'flex-start' }}><b>{findingName(f)}</b><span class={`status-pill ${GROUP_PILL[f.group]}`}>{GROUP_LABEL[f.group]}</span></div>
          <div class="small"><AnswerText text={findingLine(f)} /></div>
          {!focus && <ConfBar sure={f.sure} />}
          {!focus && <div class="small muted"><span class={f.helps ? 'good' : 'bad'}>{f.helps ? 'Better' : 'Worse'} {f.kind === 'buildup' ? 'when regular' : 'on those days'}</span> · {f.kind === 'buildup' ? `${f.eras.length} ${f.eras.length === 1 ? 'switch' : 'switches'}` : `${f.test} vs ${f.other} days`}{f.change ? ` · ${CHANGE_TEXT[f.change]}` : ''}</div>}
          {also.length > 0 && <div class="small"><b>Also:</b> {alsoText(also)}</div>}
        </div>
      </a>
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        {(focus || f.group === 'building' || f.group === 'faded') && <a class="btn small-btn" href={focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome)}>Make it a focused test</a>}
        <button class="btn small-btn quiet" onClick={() => onArchive(f)}>Archive</button>
      </div>
    </div>
  );
}

const FILTER_KEY = 'hd.findings.filter';
interface Filter { measure: string; habit: string; kind: FindingKind | ''; way: 'all' | 'helps' | 'hurts' }
function loadFilter(): Filter {
  try { const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null'); if (v && typeof v === 'object') return { measure: v.measure ?? '', habit: v.habit ?? '', kind: v.kind ?? '', way: v.way ?? 'all' }; } catch { /* none saved */ }
  return { measure: '', habit: '', kind: '', way: 'all' };
}

/** Category chips: only the categories that have something in them. */
function FilterBar({ flt, setFlt, findings, pairs, shown }: { flt: Filter; setFlt: (f: Filter) => void; findings: Finding[]; pairs: TestDef[]; shown: number }) {
  const measures = MEASURE_CATS.filter((c) => findings.some((f) => measureCat(f.outcome) === c) || pairs.some((t) => measureCat(t.outcome) === c));
  const habits = HABIT_CATS.filter((c) => findings.some((f) => habitCat(f.habit.source) === c) || pairs.some((t) => habitCat(t.testSource) === c || habitCat(t.andSource ?? '') === c));
  const on = !!(flt.measure || flt.habit || flt.kind || flt.way !== 'all');
  const kinds = (Object.keys(KIND_LABEL) as FindingKind[]).filter((k) => findings.some((f) => f.kind === k));
  const chip = (label: string, pressed: boolean, click: () => void) => <button key={label} class="chip" aria-pressed={pressed ? 'true' : 'false'} onClick={click}>{label}</button>;
  return (
    <div class="card stack filter-bar" style={{ gap: '8px' }}>
      {kinds.length > 1 && <div class="filter-row"><span class="filter-label">Kind</span><div class="chips">{kinds.map((k) => chip(KIND_LABEL[k], flt.kind === k, () => setFlt({ ...flt, kind: flt.kind === k ? '' : k })))}</div></div>}
      <div class="filter-row"><span class="filter-label">Measure</span><div class="chips">{measures.map((c) => chip(c, flt.measure === c, () => setFlt({ ...flt, measure: flt.measure === c ? '' : c })))}</div></div>
      <div class="filter-row"><span class="filter-label">Habit</span><div class="chips">{habits.map((c) => chip(c, flt.habit === c, () => setFlt({ ...flt, habit: flt.habit === c ? '' : c })))}</div></div>
      <div class="between" style={{ gap: '8px', flexWrap: 'wrap' }}>
        <div class="seg" role="group" aria-label="Direction">
          {([['all', 'All'], ['helps', 'Helps'], ['hurts', 'Worse']] as const).map(([k, l]) => <button key={k} aria-pressed={flt.way === k ? 'true' : 'false'} onClick={() => setFlt({ ...flt, way: k })}>{l}</button>)}
        </div>
        {on && <span class="small muted">{shown} shown · <button class="link-btn" onClick={() => setFlt({ measure: '', habit: '', kind: '', way: 'all' })}>Clear</button></span>}
      </div>
    </div>
  );
}

export function FindingsTab() {
  const { model, saveFindings, addTests, toast } = useApp();
  const result = useFindings();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flt, setFltState] = useState<Filter>(loadFilter);
  const setFlt = (f: Filter) => { setFltState(f); try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private window */ } };
  const today = todayIso();
  const p = useMemo(() => (model && result ? prepare(model.testByDate, today) : null), [model, result, today]);
  if (!model) return null;
  if (!result) return <div class="card muted">Working out findings from all your years… This happens once a day.</div>;

  const archivedAll = model.findings.filter((r) => r.archivedOn);
  const keyOk = (sources: string[], outcome: string) =>
    (!flt.measure || measureCat(outcome) === flt.measure) && (!flt.habit || sources.some((x) => habitCat(x) === flt.habit));
  const fOk = (f: Finding) => (!flt.kind || f.kind === flt.kind) && keyOk([f.habit.source, ...(f.habit.and ? [f.habit.and.source] : [])], f.outcome) && (flt.way === 'all' || (f.group !== 'focus' && f.helps === (flt.way === 'helps')));
  const archived = new Map(archivedAll.filter((r) => { const k = keyParts(r.key.replace('~build>', '>')); return keyOk(k.sources, k.outcome) && flt.way === 'all' && (!flt.kind || kindOfKey(r.key) === flt.kind); }).map((r) => [r.key, r]));
  const archivedKeys = new Set(archivedAll.map((r) => r.key));
  const liveAll = result.findings.filter((f) => !archivedKeys.has(f.key));
  const live = liveAll.filter(fOk);
  // Other findings for the same habit, for the "Also" line on each card.
  const byHabit = new Map<string, Finding[]>();
  const hk = (f: Finding) => `${f.kind}:${habitKey(f.habit)}`;
  for (const f of liveAll) if (f.group === 'confirmed' || f.group === 'building') byHabit.set(hk(f), [...(byHabit.get(hk(f)) ?? []), f]);
  const alsoFor = (f: Finding) => (byHabit.get(hk(f)) ?? []).filter((x) => x.key !== f.key);
  const by = (g: Finding['group']) => live.filter((f) => f.group === g);
  const filtered = !!(flt.measure || flt.habit || flt.kind || flt.way !== 'all');
  const building = by('building');
  const shownBuilding = more ? building : building.slice(0, 8);
  const history = model.tests.filter((t) => t.kind === 'history' && !isArchived(t));
  const pairOk = (t: TestDef) => keyOk([t.testSource, t.andSource ?? ''], t.outcome) && flt.way === 'all' && !flt.kind;
  const pairsAll = model.tests.filter((t) => t.kind === 'pair' && !isArchived(t));
  const pairs = pairsAll.filter(pairOk);
  const archivedPairs = model.tests.filter((t) => t.kind === 'pair' && isArchived(t) && pairOk(t));
  const suggestions = p ? suggestPairs(p, live, model.tests) : [];

  const archive = async (f: Finding) => {
    try {
      await saveFindings([{ key: f.key, name: findingName(f), group: f.group, since: model.findings.find((r) => r.key === f.key)?.since, sure: f.group === 'focus' ? null : f.sure, archivedOn: today }]);
      toast('Archived. It keeps its last result and you can restore it below.');
    } catch (e) { toast((e as Error).message); }
  };
  const restore = async (r: FindingRecord) => {
    try {
      await saveFindings([{ ...r, archivedOn: undefined }]);
      toast('Restored.');
    } catch (e) { toast((e as Error).message); }
  };
  const addPairs = async (list: { name: string; a: [string, string, string]; b: [string, string, string]; outcome: string; better: 'higher' | 'lower' }[]) => {
    const room = MAX_ACTIVE_PAIRS - pairsAll.length;
    if (room <= 0) { toast(`${MAX_ACTIVE_PAIRS} combinations are already being watched. Archive one first.`); return; }
    setBusy(true);
    try {
      const ids: TestDef[] = [...model.tests];
      const rows = list.slice(0, room).map((x) => {
        const id = newTestId(ids);
        const t: Omit<TestDef, 'row'> = { id, name: x.name, category: 'Combinations', kind: 'pair', status: 'Watching', round: 1, testSource: x.a[0], testRule: x.a[1] as TestDef['testRule'], testValue: x.a[2], andSource: x.b[0], andRule: x.b[1] as TestDef['testRule'], andValue: x.b[2], compare: 'all other days', outcome: x.outcome, readWhen: '', better: x.better, daysEachSide: 15, notes: '', retestAfterDays: 0 };
        ids.push({ ...t, row: 0 });
        return t;
      });
      await addTests(rows);
      toast(`Watching ${rows.length} combination${rows.length === 1 ? '' : 's'}.`);
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const section = (title: string, list: Finding[], note?: string) => list.length ? (
    <div class="stack">
      <div class="section-label">{title} ({list.length})</div>
      {note && <div class="small muted">{note}</div>}
      {list.map((f) => <FindingCard key={f.key} f={f} onArchive={archive} also={alsoFor(f)} />)}
    </div>
  ) : null;

  return (
    <>
      <div class="small muted">Natural tests, checked by the app every day over all your years, in three kinds: <b>Day to day</b> (a habit on a day vs days without it), <b>Your body</b> (starting from last night's sleep, HRV or a stressful day) and <b>Build-up</b> (weeks of doing something regularly, read around each time you started or stopped). The % is how sure it is. {result.checked} pairs checked, so a few Building ones will be chance; Confirmed needs 99% and to hold in two separate periods.</div>
      <FilterBar flt={flt} setFlt={setFlt} findings={liveAll} pairs={pairsAll} shown={live.length} />
      {section('Confirmed', by('confirmed'))}
      {building.length > 0 && (
        <div class="stack">
          <div class="section-label">Building ({building.length})</div>
          {shownBuilding.map((f) => <FindingCard key={f.key} f={f} onArchive={archive} also={alsoFor(f)} />)}
          {building.length > 8 && <button class="btn quiet" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${building.length - 8} more`}</button>}
        </div>
      )}
      {section('Needs a focused test', by('focus'), "Habits you almost always (or almost never) do. Natural days can't tell what they do, so a short on/off test is the only way.")}

      <div class="stack">
        {(pairs.length > 0 || !filtered) && <div class="section-label">Combinations ({pairsAll.length} of {MAX_ACTIVE_PAIRS})</div>}
        {pairs.map((t) => p && <PairCard key={t.id} t={t} p={p} />)}
        {!pairsAll.length && (
          <div class="card stack" style={{ gap: '8px' }}>
            <span>Watch two habits together, like a long fast with low carbs. A starter set of pairs with a known reason to work together is ready.</span>
            <button class="btn primary" disabled={busy} onClick={() => addPairs(starterPairs(model.settings, model.cols.supplements.map((c) => c.name)))}>{busy ? 'Adding…' : 'Add the starter pairs'}</button>
          </div>
        )}
        {!filtered && suggestions.map((s) => (
          <div class="card stack" key={`${s.a.source}+${s.b.source}`} style={{ gap: '6px' }}>
            <b>Try them together? {s.a.name} and {lc(s.b.name)}</b>
            <span class="small muted">Both look good for {lc(OUTCOMES.find((o) => o.id === s.outcome)?.label ?? s.outcome)} on their own, and you've done both on {s.together} days.</span>
            <button class="btn small-btn" disabled={busy} onClick={() => addPairs([{ name: `${s.a.name} and ${lc(s.b.name)}`, a: [s.a.source, s.a.rule, s.a.value], b: [s.b.source, s.b.rule, s.b.value], outcome: s.outcome, better: OUTCOMES.find((o) => o.id === s.outcome)?.better ?? 'higher' }])}>Watch this pair</button>
          </div>
        ))}
      </div>

      {history.length > 0 && !filtered && (
        <div class="stack">
          <div class="section-label">From your history ({history.length})</div>
          {history.map((t) => {
            const a = historyAnswer(t, model);
            return (
              <a key={t.id} class="card stack" href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '4px' }}>
                <div class="between"><b>{t.name}</b><span class={`status-pill ${a.tone === 'info' ? '' : 'good'}`}>{a.tone === 'info' ? 'No answer yet' : 'Answer'}</span></div>
                <div class="small"><AnswerText text={a.short} /></div>
              </a>
            );
          })}
        </div>
      )}

      {section('Faded', by('faded'), 'Used to hold in earlier years, not in the last 12 months.')}

      {(archived.size > 0 || archivedPairs.length > 0) && (
        <div class="stack">
          <div class="section-label">Archived ({archived.size + archivedPairs.length})</div>
          {[...archived.values()].map((r) => (
            <div class="card between" key={r.key} style={{ gap: '10px' }}>
              <div style={{ minWidth: 0 }}><b>{r.name || r.key}</b><div class="small muted">{r.sure != null ? `${pctText(r.sure)} sure` : 'No %'}{r.group ? ` · was ${GROUP_LABEL[r.group].toLowerCase()}` : ''} · archived {shortDate(r.archivedOn)}</div></div>
              <button class="btn small-btn" onClick={() => restore(r)}>Restore</button>
            </div>
          ))}
          {archivedPairs.map((t) => <a key={t.id} class="card" href={`#/tests/${t.id}`} style={{ color: 'inherit' }}><b>{t.name}</b><div class="small muted">Combination · archived</div></a>)}
        </div>
      )}
      {filtered && !live.length && !pairs.length && <div class="card muted">Nothing matches these filters.</div>}
      {!filtered && !live.length && !pairs.length && <div class="card muted">No findings yet. They need at least 15 days with and 15 without a habit, with the outcome recorded.</div>}
    </>
  );
}

function PairCard({ t, p }: { t: TestDef; p: ReturnType<typeof prepare> }) {
  const r = readPair(p, t);
  const o = OUTCOMES.find((x) => x.id === t.outcome);
  const waiting = r ? r.cells.filter((c) => c.n < 15).length : 4;
  return (
    <a class="card stack finding-card" href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '6px' }}>
      <div class="finding-main">
        <BigPct sure={r?.ready ? r.sure : null} label={r?.ready ? 'sure' : 'waiting'} />
        <div class="stack" style={{ gap: '6px', minWidth: 0, flex: 1 }}>
          <div class="between" style={{ alignItems: 'flex-start' }}><b>{t.name}</b><span class="status-pill">Combination</span></div>
          <div class="small">{r?.ready
            ? <AnswerText text={`${o?.label ?? t.outcome}: <b>${fmt(r.togetherRaw, 1)}</b> on days with both vs <b>${fmt(r.bestAloneRaw, 1)}</b> for the better one alone.`} />
            : `${waiting} of the 4 boxes still need 15 days. ${r ? r.cells.map((c) => c.n).join(' · ') : ''} days so far.`}</div>
          {r?.ready && r.sure != null && <ConfBar sure={r.sure} />}
        </div>
      </div>
    </a>
  );
}

export function PairView({ t }: { t: TestDef }) {
  const { model, setTestStatus, toast } = useApp();
  const today = todayIso();
  const p = useMemo(() => (model ? prepare(model.testByDate, today) : null), [model, today]);
  if (!model || !p) return null;
  const r = readPair(p, t);
  const o = OUTCOMES.find((x) => x.id === t.outcome);
  const a = sourceLabel(t.testSource);
  const b = sourceLabel(t.andSource ?? '');
  const cell = (x: boolean, y: boolean) => r?.cells.find((c) => c.a === x && c.b === y);
  const dp = o?.unit === 'kg' ? 2 : 1;
  const box = (x: boolean, y: boolean) => {
    const c = cell(x, y);
    const best = r?.ready && x && y;
    return <td class={`pair-cell${best ? ' best' : ''}${c && c.n < 15 ? ' few' : ''}`}><div class="v">{fmt(c?.raw, dp)}</div><div class="small muted">{c?.n ?? 0} days</div></td>;
  };
  const archived = isArchived(t);
  const toggle = async () => {
    try { await setTestStatus(t, archived ? 'Watching' : 'Archived'); toast(archived ? 'Restored.' : 'Archived. It keeps its result.'); } catch (e) { toast((e as Error).message); }
  };
  return (
    <>
      <div class="card stack">
        <div class="finding-main"><BigPct sure={r?.ready ? r.sure : null} label={r?.ready ? 'sure' : 'waiting'} />
          <div class="small">{r?.ready ? <>How sure the app is that doing both beats the better of the two alone on <b>{lc(o?.label ?? t.outcome)}</b>, trend-adjusted.</> : 'Each box needs 15 days before the app reads it.'}</div>
        </div>
        {r?.ready && r.sure != null && <ConfBar sure={r.sure} />}
      </div>
      <div class="card">
        <h2>{o?.label ?? t.outcome}</h2>
        <table class="pair-grid">
          <thead><tr><th /><th>{b} {t.andRule && t.andRule !== 'marked' ? `${t.andRule.replace('_', ' ')} ${t.andValue}` : ''}</th><th>Not</th></tr></thead>
          <tbody>
            <tr><th>{a} {t.testRule && t.testRule !== 'marked' ? `${t.testRule.replace('_', ' ')} ${t.testValue}` : ''}</th>{box(true, true)}{box(true, false)}</tr>
            <tr><th>Not</th>{box(false, true)}{box(false, false)}</tr>
          </tbody>
        </table>
        <div class="small muted">Plain averages in each box. The % compares the trend-adjusted values, so slow drifts over the years don't count. Greyed boxes have under 15 days.</div>
      </div>
      <button class="btn" onClick={toggle}>{archived ? 'Restore' : 'Archive'}</button>
    </>
  );
}

export function FindingDetail({ k }: { k: string }) {
  const { model, saveFindings, toast } = useApp();
  const result = useFindings();
  const today = todayIso();
  const p = useMemo(() => (model ? prepare(model.testByDate, today) : null), [model, today]);
  const key = decodeURIComponent(k);
  // Every measure the app knows, not just the finding ones, for the "what else changes" table.
  const effects = useMemo(() => {
    const f = result?.findings.find((x) => x.key === key);
    if (!model || !f || f.group === 'focus' || f.kind === 'buildup') return [];
    return habitEffects(prepare(model.testByDate, today, OUTCOMES.map((o) => o.id)), f.habit, model.tests);
  }, [model, result, key, today]);
  const back = <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Findings</a>;
  if (!model || !result || !p) return <div class="page">{back}<div class="card muted">Working out findings…</div></div>;
  const f = result.findings.find((x) => x.key === key);
  const rec = model.findings.find((r) => r.key === key);
  if (!f) return <div class="page">{back}<div class="card muted">{rec ? `${rec.name}: no longer a finding with today's data.` : 'Finding not found.'}</div></div>;
  const build = f.kind === 'buildup';
  const conf = build ? null : confounder(p, f, habitsFor(model));

  const dp = dpFor(f);
  const archive = async () => {
    try {
      await saveFindings([{ key: f.key, name: findingName(f), group: f.group, since: rec?.since, sure: f.sure, archivedOn: rec?.archivedOn ? undefined : today }]);
      toast(rec?.archivedOn ? 'Restored.' : 'Archived.');
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      {back}
      <h1 style={{ fontSize: '22px' }}>{findingName(f)}</h1>
      <div class={`answer ${f.group === 'confirmed' ? 'clear' : f.group === 'building' ? 'lean' : 'info'}`}>
        <div class="tag">{GROUP_LABEL[f.group]} · {KIND_LABEL[f.kind]}</div>
        <div class="title">{f.group === 'focus' ? 'Natural days can’t tell' : f.helps ? `${f.habit.name} helps` : `Better without: ${lc(f.habit.name)}`}</div>
        <div class="line"><AnswerText text={findingLine(f)} /></div>
      </div>
      {f.group !== 'focus' && (
        <div class="card stack">
          <div class="finding-main"><BigPct sure={f.sure} /><div>{build
            ? <><b>{pctText(f.sure)} sure</b> that {lc(f.outcomeLabel)} is {f.helps ? 'better' : 'worse'} while you {f.habit.phrase}, from {f.eras.length} {f.eras.length === 1 ? 'start or stop' : 'starts and stops'}.{f.eras.length < 3 ? ' Confirmed needs at least 3.' : ''}</>
            : <><b>{pctText(f.sure)} sure</b> that days you {f.habit.phrase} come out {f.helps ? 'better' : 'worse'} on {lc(f.outcomeLabel)}, from {f.test + f.other} days.</>}</div></div>
          <ConfBar sure={f.sure} />
        </div>
      )}
      <div class="card">
        <h2>{build ? 'Each start and stop' : 'Then and now'}</h2>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Period</th><th class="opt">Dates</th><th class="num">Gap</th><th class="num">Days</th></tr></thead>
          <tbody>{f.eras.map((e) => (
            <tr key={e.label}><td>{e.label}</td><td class="opt muted">{shortDate(e.from)} {e.from.slice(2, 4)} – {shortDate(e.to)} {e.to.slice(2, 4)}</td><td class="num">{signed(e.gap, dp)}</td><td class="num">{e.test} vs {e.other}</td></tr>
          ))}</tbody>
        </table></div>
        {build
          ? <div class="small muted">Each row compares the 4 weeks before a start or stop with weeks 3 to 6 after, as the gap while doing it regularly. Plain values, not trend-adjusted, because a slow effect is what trend adjustment removes; so a season or another change at the same time could also explain one row. Rows that agree are what count.</div>
          : <>
            <div class="small">{f.change ? `Lately the effect is ${CHANGE_TEXT[f.change]}.` : 'Not enough days in both periods to compare them yet.'}</div>
            <div class="small muted">Gap is trend-adjusted: each day against your own 28 days before. A focused test on this habit and outcome adds its own row and counts towards the %.</div>
          </>}
      </div>
      {build && <BuildUpChart f={f} p={p} />}
      {f.group !== 'focus' && !build && <EffectsCard effects={effects} main={f.outcome} findingKeys={new Set(result.findings.map((x) => x.key))} />}
      {conf && (
        <div class="card stack">
          <h2>Could something else explain it?</h2>
          <div class="small">On these days you also more often had <b>{lc(conf.name)}</b> ({Math.round(conf.rateOn * 100)}% vs {Math.round(conf.rateOff * 100)}% of other days). With that held level, the gap is <b>{signed(conf.adjusted, dp)}</b>{conf.adjusted != null && Math.abs(conf.adjusted) < Math.abs(f.gap) / 2 ? ', much smaller, so a focused test would help.' : ', so it still holds.'}</div>
        </div>
      )}
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        <a class="btn primary" href={focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome)}>Make it a focused test</a>
        <button class="btn" onClick={archive}>{rec?.archivedOn ? 'Restore' : 'Archive'}</button>
      </div>
    </div>
  );
}

const effectWord = (e: Effect) => (e.sure >= 0.95 ? (e.helps ? 'Better' : 'Worse') : e.sure >= 0.8 ? (e.helps ? 'Leaning better' : 'Leaning worse') : 'No clear change');

/** Every measure the app has, on days with the habit vs without: the old "what else changed" table. */
function EffectsCard({ effects, main, findingKeys }: { effects: Effect[]; main: string; findingKeys: Set<string> }) {
  const [all, setAll] = useState(false);
  if (!effects.length) return null;
  const rows = [...effects].sort((a, b) => (a.outcome === main ? -1 : b.outcome === main ? 1 : b.sure - a.sure));
  const clear = rows.filter((e) => e.outcome === main || e.sure >= 0.8);
  const shown = all ? rows : clear;
  return (
    <div class="card">
      <h2>What else changes on those days</h2>
      <div class="table-wrap"><table class="data effects">
        <thead><tr><th>Measure</th><th class="num">Those days</th><th class="num">Others</th><th class="num">Sure</th><th>Read</th></tr></thead>
        <tbody>{shown.map((e) => {
          const dp = dpFor(e);
          const name = findingKeys.has(e.key) && e.outcome !== main ? <a href={findingHref(e.key)}>{e.outcomeLabel}</a> : e.outcomeLabel;
          const tone = e.sure >= 0.8 ? (e.helps ? 'better' : 'worse') : '';
          return (
            <tr key={e.outcome} class={e.outcome === main ? 'main' : ''}>
              <td>{name}{e.outcome === main && <span class="main-tag">this</span>}</td>
              <td class="num">{fmt(e.testMean, dp)}</td><td class="num muted">{fmt(e.otherMean, dp)}</td>
              <td class="num">{pctText(e.sure)}</td>
              <td class={`read ${tone}`}>{effectWord(e)}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      {clear.length <= 1 && !all && <div class="small">Nothing else clearly changes on those days.</div>}
      {rows.length > clear.length && <button class="btn quiet small-btn" onClick={() => setAll(!all)}>{all ? 'Only the clear ones' : `Show all ${rows.length} measures`}</button>}
      <div class="small muted">Every measure the app has, over all your years, trend-adjusted like the main finding. Better or Worse is 95%+ sure; Leaning is 80%+. With this many measures a couple of leanings will be chance, so treat them as leads.</div>
    </div>
  );
}

/** Weekly averages over the years, with the weeks you were doing it regularly shaded. */
function BuildUpChart({ f, p }: { f: Finding; p: ReturnType<typeof prepare> }) {
  const base: Habit = { ...f.habit, name: f.habit.name, phrase: f.habit.phrase };
  const all = buildUpWeeks(p, base, f.outcome);
  const first = all.findIndex((w) => w.v != null);
  const weeks = first < 0 ? [] : all.slice(first);
  const vals = weeks.map((w) => w.v).filter((v): v is number => v != null);
  if (vals.length < 8) return null;
  const W = 600, H = 170, L = 34, R = 6, T = 8, B = 22;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const x = (i: number) => L + (i / Math.max(1, weeks.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const bw = (W - L - R) / Math.max(1, weeks.length - 1);
  let path = '';
  weeks.forEach((w, i) => { if (w.v != null) path += `${path && weeks[i - 1]?.v != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(w.v).toFixed(1)}`; });
  const years: { i: number; y: string }[] = [];
  weeks.forEach((w, i) => { const yr = w.start.slice(0, 4); if (!years.length || years[years.length - 1].y !== yr) years.push({ i, y: yr }); });
  const dp = Math.abs(hi) >= 20 ? 0 : 1;
  return (
    <div class="card">
      <h2>{f.outcomeLabel}, week by week</h2>
      <svg viewBox={`0 0 ${W} ${H}`} class="buildup-chart" role="img" aria-label={`Weekly ${lc(f.outcomeLabel)} with regular weeks shaded`}>
        {weeks.map((w, i) => w.regular ? <rect key={i} x={x(i) - bw / 2} y={T} width={bw} height={H - T - B} class="reg" /> : null)}
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} class="grid" /><text x={L - 4} y={y(v) + 4} text-anchor="end" class="tick">{fmt(v, dp)}</text></g>)}
        <path d={path} class="line" />
        {years.filter((_, k) => years.length <= 8 || k % 2 === 0).map((t) => <text key={t.y} x={x(t.i)} y={H - 6} class="tick">{t.y}</text>)}
      </svg>
      <div class="small muted"><span class="swatch reg" /> Weeks you were {f.habit.source.startsWith('supp:') ? 'taking it' : 'doing it'} on most days. Look for the line settling higher or lower a few weeks into each shaded stretch.</div>
    </div>
  );
}
