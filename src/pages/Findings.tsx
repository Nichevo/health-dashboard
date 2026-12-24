import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived, newTestId, type TestDef } from '../data/tests';
import type { FindingRecord, OwnImportance } from '../data/findings';
import { IMPORTANCE_LABEL, findingImportance, type Importance } from '../calc/importance';
import { ImpBars } from '../ui/ImpBars';
import { KIND_LABEL, MAX_ACTIVE_PAIRS, bestCutoff, buildUpWeeks, cutoffs, type Cutoff, chanceCount, confounder, doseCurve, habitEffects, habitKey, kindOfKey, mostGainBy, prepare, readPair, starterPairs, suggestPairs, type Effect, type Finding, type FindingKind, type FindingsResult, type Habit } from '../calc/findings';
import { amountText, atLeast, pct, sizeText } from '../calc/effect';
import { thenAndNow } from '../calc/answers';
import { Ladder, SizeHead, TwoChances, helpsHref } from './sizeViews';
import type { Model } from '../data/store';
import { HABIT_CATS, MEASURE_CATS, habitCat, keyParts, measureCat } from '../calc/categories';
import { OUTCOMES } from '../calc/testEngine';
import { fmt, shortDate, signed } from '../ui/format';
import { AnswerText, historyAnswer, sourceLabel } from './testViews';
import { findingName, habitsFor, useFindings } from './useFindings';
import { EvidenceCard } from './Evidence';

// The Findings tab: natural tests the app runs by itself, combinations you
// watch, history questions, and an archive where nothing is lost.

/** Lower-cases the first letter, but leaves short forms like HRV alone. */
const lc = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** Never shows 100%: there's always some doubt. */
const pctText = (sure: number) => `${Math.min(99, Math.round(sure * 100))}%`;
export const GROUP_LABEL = { confirmed: 'Worth acting on', building: 'Building', small: 'Real but small', faded: 'Faded', focus: 'Needs a focused test' } as const;
const GROUP_PILL = { confirmed: 'strong', building: 'warn', small: '', faded: '', focus: '' } as const;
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
  if (f.kind === 'event') return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> in the 2 weeks after vs <b>${fmt(f.otherMean, dp)}${u}</b> in the 4 weeks before, across ${f.eras.length} ${f.eras.length === 1 ? 'time' : 'times'} (gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
  if (f.kind === 'later') return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> when you ${f.habit.phrase} vs <b>${fmt(f.otherMean, dp)}${u}</b> when you didn't (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
  if (f.kind === 'buildup') return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> while doing it regularly vs <b>${fmt(f.otherMean, dp)}${u}</b> while not, around ${f.eras.length} ${f.eras.length === 1 ? 'start or stop' : 'starts and stops'} (gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
  return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> on those days vs <b>${fmt(f.otherMean, dp)}${u}</b> on others (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
}

/** New test, filled in from a finding. */
export function focusLink(h: Habit, outcome: string): string {
  const q = new URLSearchParams({ name: h.name, source: h.source, rule: h.rule, value: h.value, outcome });
  return `#/tests/new?${q.toString()}`;
}

export const findingHref = (key: string) => `#/tests/f~${encodeURIComponent(key)}`;

/** "Also: sleep score +3 (81% noticeable), lowest heart rate −1.2 bpm (70%)" for the same habit's other findings. */
function AlsoLine({ also }: { also: Finding[] }) {
  if (!also.length) return null;
  const list = [...also].sort((a, b) => b.pNotice - a.pNotice);
  return (
    <div class="also-line"><b>Also:</b>{' '}
      {list.slice(0, 3).map((x, i) => (
        <span key={x.key}>{i > 0 && ', '}{lc(x.outcomeLabel)} <b class={x.group === 'small' ? '' : x.helps ? 'good' : 'bad'}>{sizeText(x.gap, x.unit)}</b> ({x.group === 'small' ? 'small' : `${pct(x.pNotice)}${i === 0 ? ' noticeable' : ''}`})</span>
      ))}
      {list.length > 3 && `, +${list.length - 3} more`}
    </div>
  );
}

/** "Day to day · 1,240 days, worth about 380 · same as earlier years". */
function metaLine(f: Finding): string {
  const days = f.kind === 'buildup' ? `${f.eras.length} ${f.eras.length === 1 ? 'start or stop' : 'starts and stops'}` : f.kind === 'event' ? `${f.eras.length} ${f.eras.length === 1 ? 'time' : 'times'}` : `${(f.test + f.other).toLocaleString()} days, worth about ${f.worth.toLocaleString()}`;
  return `${KIND_LABEL[f.kind]} · ${days}${f.change ? ` · ${CHANGE_TEXT[f.change]}` : ''}`;
}

function FindingCard({ f, onArchive, also = [] }: { f: Finding; onArchive: (f: Finding) => void; also?: Finding[] }) {
  const focus = f.group === 'focus';
  return (
    <div class="card stack finding-card" style={{ gap: '8px' }}>
      <a href={findingHref(f.key)} class="stack" style={{ color: 'inherit', gap: '8px' }}>
        <div class="between" style={{ alignItems: 'flex-start' }}><b>{findingName(f)}</b><span class={`status-pill ${GROUP_PILL[f.group]}`}>{f.group === 'confirmed' ? (f.helps ? 'Helps' : 'Worse') : GROUP_LABEL[f.group]}</span></div>
        {focus
          ? <div class="small"><AnswerText text={findingLine(f)} /></div>
          : <>
            <SizeHead gap={f.gap} lo={f.lo} hi={f.hi} unit={f.unit} helps={f.helps} small={f.group === 'small' || f.group === 'faded'} />
            <TwoChances sure={f.sure} pNotice={f.pNotice} notice={f.notice} unit={f.unit} gap={f.gap} helps={f.helps} />
          </>}
        <AlsoLine also={also} />
        <div class="small muted">{focus ? KIND_LABEL[f.kind] : metaLine(f)}</div>
      </a>
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        {(focus || f.group === 'building' || f.group === 'faded') && f.kind !== 'event' && <a class="btn small-btn" href={focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome)}>Make it a focused test</a>}
        <button class="btn small-btn quiet" onClick={() => onArchive(f)}>Archive</button>
      </div>
    </div>
  );
}

const FILTER_KEY = 'hd.findings.filter';
interface Filter { measure: string; habit: string; kind: FindingKind | ''; way: 'all' | 'helps' | 'hurts'; imp?: Importance | '' }
function loadFilter(): Filter {
  try { const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null'); if (v && typeof v === 'object') return { measure: v.measure ?? '', habit: v.habit ?? '', kind: v.kind ?? '', way: v.way ?? 'all', imp: v.imp ?? '' }; } catch { /* none saved */ }
  return { measure: '', habit: '', kind: '', way: 'all' };
}

/** Category chips: only the categories that have something in them. */
function FilterBar({ flt, setFlt, findings, pairs, shown }: { flt: Filter; setFlt: (f: Filter) => void; findings: Finding[]; pairs: TestDef[]; shown: number }) {
  const measures = MEASURE_CATS.filter((c) => findings.some((f) => measureCat(f.outcome) === c) || pairs.some((t) => measureCat(t.outcome) === c));
  const habits = HABIT_CATS.filter((c) => findings.some((f) => habitCat(f.habit.source) === c) || pairs.some((t) => habitCat(t.testSource) === c || habitCat(t.andSource ?? '') === c));
  const on = !!(flt.measure || flt.habit || flt.kind || flt.imp || flt.way !== 'all');
  const kinds = (Object.keys(KIND_LABEL) as FindingKind[]).filter((k) => findings.some((f) => f.kind === k));
  const chip = (label: string, pressed: boolean, click: () => void) => <button key={label} class="chip" aria-pressed={pressed ? 'true' : 'false'} onClick={click}>{label}</button>;
  return (
    <div class="card stack filter-bar" style={{ gap: '8px' }}>
      {kinds.length > 1 && <div class="filter-row"><span class="filter-label">Kind</span><div class="chips">{kinds.map((k) => chip(KIND_LABEL[k], flt.kind === k, () => setFlt({ ...flt, kind: flt.kind === k ? '' : k })))}</div></div>}
      <div class="filter-row"><span class="filter-label">Importance</span><div class="chips">{(['high', 'medium', 'low'] as Importance[]).map((k) => chip(IMPORTANCE_LABEL[k], flt.imp === k, () => setFlt({ ...flt, imp: flt.imp === k ? '' : k })))}</div></div>
      <div class="filter-row"><span class="filter-label">Measure</span><div class="chips">{measures.map((c) => chip(c, flt.measure === c, () => setFlt({ ...flt, measure: flt.measure === c ? '' : c })))}</div></div>
      <div class="filter-row"><span class="filter-label">Habit</span><div class="chips">{habits.map((c) => chip(c, flt.habit === c, () => setFlt({ ...flt, habit: flt.habit === c ? '' : c })))}</div></div>
      <div class="between" style={{ gap: '8px', flexWrap: 'wrap' }}>
        <div class="seg" role="group" aria-label="Direction">
          {([['all', 'All'], ['helps', 'Helps'], ['hurts', 'Worse']] as const).map(([k, l]) => <button key={k} aria-pressed={flt.way === k ? 'true' : 'false'} onClick={() => setFlt({ ...flt, way: k })}>{l}</button>)}
        </div>
        {on && <span class="small muted">{shown} shown · <button class="link-btn" onClick={() => setFlt({ measure: '', habit: '', kind: '', way: 'all', imp: '' })}>Clear</button></span>}
      </div>
    </div>
  );
}

export function FindingsTab() {
  const { model, saveFindings, addTests, toast } = useApp();
  const result = useFindings();
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [flt, setFltState] = useState<Filter>(loadFilter);
  const setFlt = (f: Filter) => { setFltState(f); try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private window */ } };
  const today = todayIso();
  const p = useMemo(() => (model && result ? prepare(model.testByDate, today, undefined, model.settings.raw, result.tau) : null), [model, result, today]);
  if (!model) return null;
  if (!result) return <div class="card muted">Working out findings from all your years… This happens once a day.</div>;

  const archivedAll = model.findings.filter((r) => r.archivedOn);
  const keyOk = (sources: string[], outcome: string) =>
    (!flt.measure || measureCat(outcome) === flt.measure) && (!flt.habit || sources.some((x) => habitCat(x) === flt.habit));
  const recBy = new Map(model.findings.map((r) => [r.key, r]));
  const impOf = (f: Finding) => findingImportance(f.key, f.group === 'focus' ? '' : f.group, recBy.get(f.key)?.importance, model.settings).level;
  const fOk = (f: Finding) => (!flt.imp || impOf(f) === flt.imp) && (!flt.kind || f.kind === flt.kind) && keyOk([f.habit.source, ...(f.habit.and ? [f.habit.and.source] : [])], f.outcome) && (flt.way === 'all' || (f.group !== 'focus' && f.helps === (flt.way === 'helps')));
  const archived = new Map(archivedAll.filter((r) => { const k = keyParts(r.key.replace('~build>', '>')); return keyOk(k.sources, k.outcome) && flt.way === 'all' && (!flt.kind || kindOfKey(r.key) === flt.kind); }).map((r) => [r.key, r]));
  const archivedKeys = new Set(archivedAll.map((r) => r.key));
  const liveAll = result.findings.filter((f) => !archivedKeys.has(f.key));
  const live = liveAll.filter(fOk);
  // Other findings for the same habit, for the "Also" line on each card.
  const byHabit = new Map<string, Finding[]>();
  const hk = (f: Finding) => `${f.kind}:${habitKey(f.habit)}`;
  for (const f of liveAll) if (f.group === 'confirmed' || f.group === 'building' || f.group === 'small') byHabit.set(hk(f), [...(byHabit.get(hk(f)) ?? []), f]);
  const alsoFor = (f: Finding) => (byHabit.get(hk(f)) ?? []).filter((x) => x.key !== f.key);
  const by = (g: Finding['group']) => live.filter((f) => f.group === g);
  const filtered = !!(flt.measure || flt.habit || flt.kind || flt.imp || flt.way !== 'all');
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

  const section = (title: string, list: Finding[], note?: string, cap = 0) => list.length ? (
    <div class="stack">
      <div class="section-label">{title} ({list.length})</div>
      {note && <div class="small muted">{note}</div>}
      {(cap && !open[title] ? list.slice(0, cap) : list).map((f) => <FindingCard key={f.key} f={f} onArchive={archive} also={alsoFor(f)} />)}
      {cap > 0 && list.length > cap && <button class="btn quiet" onClick={() => setOpen({ ...open, [title]: !open[title] })}>{open[title] ? 'Show fewer' : `Show ${list.length - cap} more`}</button>}
    </div>
  ) : null;

  return (
    <>
      <Glance result={result} live={liveAll} model={model} kind={flt.kind} onKind={(k) => setFlt({ ...flt, kind: flt.kind === k ? '' : k })} />
      {filtered && <div class="banner small between" style={{ gap: '8px' }}><span>Filters on: showing {live.length} of {liveAll.length} findings.</span><button class="link-btn" onClick={() => setFlt({ measure: '', habit: '', kind: '', way: 'all', imp: '' })}>Show all</button></div>}
      <MovedNote records={model.findings} />
      <div class="small muted">Natural tests, checked by the app every day over all your years, in three kinds: <b>Day to day</b> (a habit on a day vs days without it), <b>Your body</b> (starting from last night's sleep, HRV or a stressful day) and <b>Build-up</b> (weeks of doing something regularly, read around each time you started or stopped). Each card leads with <b>how big</b> the change is, then two chances: that there's <b>any effect</b>, and that it's at least the <b>smallest change you'd notice</b> (set per measure in Settings). <b>Worth acting on</b> needs 80%+ on the second, holding in two separate periods.</div>
      <FilterBar flt={flt} setFlt={setFlt} findings={liveAll} pairs={pairsAll} shown={live.length} />
      {section('Worth acting on', by('confirmed'))}
      {building.length > 0 && (
        <div class="stack">
          <div class="section-label">Building ({building.length})</div>
          {shownBuilding.map((f) => <FindingCard key={f.key} f={f} onArchive={archive} also={alsoFor(f)} />)}
          {building.length > 8 && <button class="btn quiet" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${building.length - 8} more`}</button>}
        </div>
      )}
      {section('Real but small', by('small'), "Sure there's an effect, but probably too small to notice.", 5)}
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

/** At a glance, by kind: how many pairs are checked, how many show some effect, how many are big enough to matter. */
function Glance({ result, live, model, kind, onKind }: { result: FindingsResult; live: Finding[]; model: Model; kind: FindingKind | ''; onKind: (k: FindingKind) => void }) {
  const today = todayIso();
  const shows = (f: Finding) => f.group === 'confirmed' || f.group === 'building' || f.group === 'small';
  const effect = live.filter(shows);
  const matters = live.filter((f) => f.group === 'confirmed');
  const helps = matters.filter((f) => f.helps).length;
  const focused = model.tests.filter((t) => t.kind === 'compare' && !isArchived(t) && t.start && t.start <= today && !(t.end && t.end < today));
  const fConf = focused.map((t) => thenAndNow(t, model.testByDate, today, model.settings.raw)?.confidence ?? null);
  const fEffect = fConf.filter((c) => c && c.sure >= 0.9);
  const fMatter = fEffect.filter((c) => c!.pNotice >= 0.8);
  const history = model.tests.filter((t) => t.kind === 'history' && !isArchived(t));
  const answered = history.filter((t) => historyAnswer(t, model).tone !== 'info').length;
  const outcomes = [...new Set(matters.filter((f) => f.helps).map((f) => f.outcome))];
  const arrows = (list: Finding[]) => {
    const up = list.filter((f) => f.helps).length;
    const down = list.length - up;
    return list.length ? <span class="muted"> ({up ? `${up}↑` : ''}{up && down ? ' ' : ''}{down ? `${down}↓` : ''})</span> : null;
  };
  const chance = chanceCount(effect);
  const kinds = (Object.keys(KIND_LABEL) as FindingKind[]).filter((k) => result.checkedBy[k] > 0);
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <h2 style={{ margin: 0 }}>At a glance</h2>
      <div class="glance">
        <div><div class="n">{result.checked.toLocaleString()}</div><div class="l">being checked</div></div>
        <div class="effect"><div class="n">{effect.length}</div><div class="l">show some effect</div></div>
        <div class="matters"><div class="n">{matters.length}</div><div class="l">big enough to matter</div></div>
      </div>
      <div class="small">Of the {matters.length} that matter, <b class="good">{helps} help</b> and <b class="bad">{matters.length - helps} make things worse</b>.{chance > 0 ? ` With ${result.checked.toLocaleString()} pairs checked, about ${chance} of the ${effect.length} could be chance.` : ''}</div>
      <div class="table-wrap"><table class="data glance-table">
        <thead><tr><th>Kind</th><th class="num">Checking</th><th class="num">Effect</th><th class="num">Matters</th></tr></thead>
        <tbody>
          {kinds.map((k) => {
            const e = effect.filter((f) => f.kind === k);
            const m = matters.filter((f) => f.kind === k);
            return <tr key={k}><td><button class="link-btn" aria-pressed={kind === k ? 'true' : 'false'} style={kind === k ? { textDecoration: 'none', background: 'var(--accent)', color: '#fff', borderRadius: '6px', padding: '2px 6px' } : undefined} onClick={() => onKind(k)}>{KIND_LABEL[k]}</button></td><td class="num">{result.checkedBy[k]}</td><td class="num">{e.length}</td><td class="num"><b>{m.length}</b>{arrows(m)}</td></tr>;
          })}
          {focused.length > 0 && <tr><td><a href="#/tests?focused">Focused tests</a></td><td class="num">{focused.length} running</td><td class="num">{fEffect.length}</td><td class="num"><b>{fMatter.length}</b></td></tr>}
          {history.length > 0 && <tr><td>From history</td><td class="num">{history.length} questions</td><td class="num" colSpan={2}>{answered} answered</td></tr>}
        </tbody>
      </table></div>
      <div class="small muted">↑ helps · ↓ worse · tap a kind to see just those, tap again for all</div>
      {outcomes.length > 0 && (
        <div class="stack" style={{ gap: '8px' }}>
          <b>What helps…</b>
          <div class="chips helps-chips">
            {outcomes.map((o) => <a key={o} href={helpsHref(o)}>{OUTCOMES.find((x) => x.id === o)?.label ?? o}<span>{matters.filter((f) => f.helps && f.outcome === o).length}</span></a>)}
          </div>
        </div>
      )}
    </div>
  );
}

const MOVED_KEY = 'hd.findings.movedSeen';

/** Once, after the way of working findings out changed: what moved, and its old %. */
function MovedNote({ records }: { records: FindingRecord[] }) {
  const today = todayIso();
  const moved = records.filter((r) => r.movedOn && r.before && Date.parse(today) - Date.parse(r.movedOn) < 30 * 86_400_000);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(MOVED_KEY) === moved[0]?.movedOn; } catch { return false; } });
  const [all, setAll] = useState(false);
  if (!moved.length || hidden) return null;
  const was = (b: string) => {
    const [g, s] = b.split(' ');
    // Before the change, 'confirmed' was called Confirmed.
    const label = g === 'confirmed' ? 'Confirmed' : GROUP_LABEL[g as keyof typeof GROUP_LABEL] ?? 'not a finding';
    return `${label}${s ? `, ${pctText(Number(s))}` : ''}`;
  };
  const now = (g: string) => (g ? GROUP_LABEL[g as keyof typeof GROUP_LABEL] : 'no longer a finding');
  const hide = () => { setHidden(true); try { localStorage.setItem(MOVED_KEY, moved[0].movedOn!); } catch { /* private window */ } };
  return (
    <div class="banner stack" style={{ gap: '8px' }}>
      <b>How sure is now worked out more carefully ({shortDate(moved[0].movedOn)})</b>
      <div class="small">Neighbouring days are alike, so they now count less, and lucky pairs are pulled back. Each finding also says whether it's big enough to notice. So {moved.length} {moved.length === 1 ? 'finding' : 'findings'} moved. Their old % is kept in the Findings table under Data.</div>
      <ul class="plain small">
        {(all ? moved : moved.slice(0, 5)).map((r) => <li key={r.key}><a href={findingHref(r.key)}>{r.name}</a>: was {was(r.before!)}, now {now(r.group)}</li>)}
      </ul>
      <div class="row" style={{ gap: '8px' }}>
        {moved.length > 5 && <button class="btn small-btn quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${moved.length}`}</button>}
        <button class="btn small-btn" onClick={hide}>Got it</button>
      </div>
    </div>
  );
}

function PairCard({ t, p }: { t: TestDef; p: ReturnType<typeof prepare> }) {
  const r = readPair(p, t);
  const o = OUTCOMES.find((x) => x.id === t.outcome);
  const waiting = r ? r.cells.filter((c) => c.n < 15).length : 4;
  const sz = r?.ready ? r.size : null;
  const helps = !!sz && (sz.gap > 0) === (r!.better === 'higher');
  return (
    <a class="card stack finding-card" href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '8px' }}>
      <div class="between" style={{ alignItems: 'flex-start' }}><b>{t.name}</b><span class="status-pill">Combination</span></div>
      {sz && <SizeHead gap={sz.gap} lo={sz.lo} hi={sz.hi} unit={r!.unit} helps={helps} small={sz.pNotice < 0.2} />}
      {sz && <TwoChances sure={sz.sure} pNotice={sz.pNotice} notice={sz.notice} unit={r!.unit} gap={sz.gap} helps={helps} />}
      <div class="small">{r?.ready
        ? <AnswerText text={`${o?.label ?? t.outcome}: <b>${fmt(r.togetherRaw, 1)}</b> on days with both vs <b>${fmt(r.bestAloneRaw, 1)}</b> for the better one alone.`} />
        : `${waiting} of the 4 boxes still need 15 days. ${r ? r.cells.map((c) => c.n).join(' · ') : ''} days so far.`}</div>
      {sz && <div class="small muted">Both together vs the better one alone · worth about {r!.worth} separate days</div>}
    </a>
  );
}

export function PairView({ t }: { t: TestDef }) {
  const { model, setTestStatus, toast } = useApp();
  const today = todayIso();
  const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw) : null), [model, today]);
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
        {r?.ready && r.size
          ? <>
            <div class="small">Doing both against the better of the two alone, on <b>{lc(o?.label ?? t.outcome)}</b> (trend-adjusted):</div>
            <SizeHead gap={r.size.gap} lo={r.size.lo} hi={r.size.hi} unit={r.unit} helps={(r.size.gap > 0) === (r.better === 'higher')} small={r.size.pNotice < 0.2} />
            <TwoChances sure={r.size.sure} pNotice={r.size.pNotice} notice={r.size.notice} unit={r.unit} gap={r.size.gap} helps={(r.size.gap > 0) === (r.better === 'higher')} />
            <div class="small muted">Similar days count less, so these days are worth about {r.worth} separate ones.</div>
          </>
          : <div class="small">Each box needs 15 days before the app reads it.</div>}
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

/** How much this matters, worked out, with your own say (saved in the Findings tab). */
function ImportanceCard({ model, f, rec }: { model: Model; f: Finding; rec: FindingRecord | undefined }) {
  const { saveFindings, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const own = rec?.importance ?? '';
  const imp = findingImportance(f.key, f.group, own, model.settings);
  const auto = findingImportance(f.key, f.group, '', model.settings);
  const set = async (v: OwnImportance) => {
    setBusy(true);
    try {
      await saveFindings([{ key: f.key, name: rec?.name || findingName(f), group: rec?.group ?? f.group, since: rec?.since, sure: rec?.sure ?? f.sure, archivedOn: rec?.archivedOn, method: rec?.method, before: rec?.before, movedOn: rec?.movedOn, importance: v }]);
      toast(v === 'mine' ? 'Marked as mattering to you' : v === 'low' ? 'Marked not important' : 'Back to automatic');
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const chip = (v: OwnImportance, label: string) => <button type="button" class="chip" disabled={busy} aria-pressed={own === v ? 'true' : 'false'} onClick={() => set(v)}>{label}</button>;
  return (
    <div class="card stack" style={{ gap: '8px' }}>
      <div class="between"><h2 style={{ margin: 0 }}>Importance</h2><span class="row" style={{ gap: '8px' }}><ImpBars level={imp.level} /><b>{IMPORTANCE_LABEL[imp.level]}</b></span></div>
      <div class="imp-why small">
        <span>How sure and how big</span><b>{auto.why.sureBig}</b>
        <span>About a goal or a main measure</span><b>{auto.why.main ? 'Yes' : 'No'}</b>
        <span>Something you can change</span><b>{auto.why.change ? 'Yes' : 'No'}</b>
      </div>
      <div class="chips" role="group" aria-label="Your say">{chip('', `Automatic (${IMPORTANCE_LABEL[auto.level].toLowerCase()})`)}{chip('mine', 'Matters to me')}{chip('low', 'Not important')}</div>
      <div class="small muted">High ones show on Today and at the top of Insights. "Not important" keeps it here, just off Today and the top of Insights.</div>
    </div>
  );
}

export function FindingDetail({ k }: { k: string }) {
  const { model, saveFindings, toast } = useApp();
  const result = useFindings();
  const today = todayIso();
  const tau = result?.tau;
  const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw, tau) : null), [model, today, tau]);
  const key = decodeURIComponent(k);
  // Every measure the app knows, not just the finding ones, for the "what else changes" table.
  const effects = useMemo(() => {
    const f = result?.findings.find((x) => x.key === key);
    if (!model || !f || f.group === 'focus' || (f.kind !== 'daily' && f.kind !== 'body')) return [];
    return habitEffects(prepare(model.testByDate, today, OUTCOMES.map((o) => o.id), model.settings.raw, result?.tau), f.habit, model.tests);
  }, [model, result, key, today]);
  const back = <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Findings</a>;
  if (!model || !result || !p) return <div class="page">{back}<div class="card muted">Working out findings…</div></div>;
  const f = result.findings.find((x) => x.key === key);
  const rec = model.findings.find((r) => r.key === key);
  if (!f) return <div class="page">{back}<div class="card muted">{rec ? `${rec.name}: no longer a finding with today's data.` : 'Finding not found.'}</div></div>;
  const build = f.kind === 'buildup' || f.kind === 'event';
  const event = f.kind === 'event';
  const focus = f.group === 'focus';
  // Same-day reads only: a delayed or event read isn't about the habit on the day.
  const plain = f.kind === 'daily' || f.kind === 'body';
  const conf = plain ? confounder(p, f, habitsFor(model)) : null;
  const dose = plain && !focus ? doseCurve(p, f.habit, f.outcome) : null;
  const cuts = plain && !focus ? cutoffs(p, f.habit, f.outcome) : [];

  const dp = dpFor(f);
  const archive = async () => {
    try {
      await saveFindings([{ key: f.key, name: findingName(f), group: f.group, since: rec?.since, sure: f.sure, archivedOn: rec?.archivedOn ? undefined : today }]);
      toast(rec?.archivedOn ? 'Restored.' : 'Archived.');
    } catch (e) { toast((e as Error).message); }
  };
  const notice = amountText(f.notice, f.unit);
  const shrunk = Math.abs(f.rawGap - f.gap) > Math.abs(f.rawGap) * 0.05;
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      {back}
      <h1 style={{ fontSize: '22px' }}>{findingName(f)}</h1>
      <div class={`answer ${f.group === 'confirmed' ? 'clear' : f.group === 'building' ? 'lean' : 'info'}`}>
        <div class="tag">{f.group === 'confirmed' ? `Worth acting on · ${f.helps ? 'helps' : 'worse'}` : GROUP_LABEL[f.group]} · {KIND_LABEL[f.kind]}</div>
        <div class="title">{focus ? 'Natural days can’t tell' : `${sizeText(f.gap, f.unit)} ${lc(f.outcomeLabel)}`}</div>
        <div class="line"><AnswerText text={findingLine(f)} />{!focus && <> Most likely between <b>{sizeText(f.lo, f.unit)}</b> and <b>{sizeText(f.hi, f.unit)}</b>.</>}</div>
      </div>
      <ImportanceCard model={model} f={f} rec={rec} />
      {!focus && (
        <div class="card stack">
          <h2 style={{ margin: 0 }}>How sure, by size</h2>
          <div class="small">Chance the change is at least…</div>
          <Ladder gap={f.gap} se={f.se} notice={f.notice} unit={f.unit} helps={f.helps} />
          <div class="small muted">Bold row: the smallest change in {lc(f.outcomeLabel)} you'd notice, <b>{notice}</b>. <a href="#/setup">Change it in Settings</a>.</div>
        </div>
      )}
      <div class="card">
        <h2>{event ? 'Each time' : build ? 'Each start and stop' : 'Then and now'}</h2>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Period</th><th class="opt">Dates</th><th class="num">Gap</th>{!focus && <th class="num">≥ {notice}</th>}<th class="num">Days</th><th class="num opt">Worth</th></tr></thead>
          <tbody>{f.eras.map((e) => (
            <tr key={e.label}><td>{e.label}</td><td class="opt muted">{shortDate(e.from)} {e.from.slice(2, 4)} – {shortDate(e.to)} {e.to.slice(2, 4)}</td><td class="num">{sizeText(e.gap, f.unit)}</td>{!focus && <td class="num">{e.gap != null && e.se ? pct(atLeast({ gap: e.gap, se: e.se }, f.notice)) : '–'}</td>}<td class="num">{e.test} vs {e.other}</td><td class="num opt">{e.worth}</td></tr>
          ))}</tbody>
        </table></div>
        {event
          ? <div class="small muted">Each row compares the 4 weeks before it started with the 2 weeks after it ended. Plain values, not trend-adjusted, so a season or something else at the same time could also explain one row. Rows that agree are what count. Add events in Log.</div>
          : build
          ? <div class="small muted">Each row compares the 4 weeks before a start or stop with weeks 3 to 6 after, as the gap while doing it regularly. Plain values, not trend-adjusted, because a slow effect is what trend adjustment removes; so a season or another change at the same time could also explain one row. Rows that agree are what count.</div>
          : <>
            <div class="small">{f.change ? `Lately the effect is ${CHANGE_TEXT[f.change]}.` : 'Not enough days in both periods to compare them yet.'}</div>
            <div class="small muted">Gap is trend-adjusted: each day against your own 28 days before. Worth is how many separate days they count as.{f.kind === 'later' ? ' Only days with nothing done since count, so a habit done in runs doesn’t just repeat its same-day effect.' : ' A focused test on this habit and outcome adds its own row.'}</div>
          </>}
      </div>
      {!focus && (plain || f.kind === 'later') && <EvidenceCard f={f} p={p} />}
      {f.kind === 'buildup' && <BuildUpChart f={f} p={p} />}
      {dose && <DoseCard f={f} bins={dose} />}
      {cuts.length >= 3 && <CutoffCard f={f} cuts={cuts} />}
      {!focus && plain && <EffectsCard effects={effects} main={f.outcome} findingKeys={new Set(result.findings.map((x) => x.key))} />}
      {conf && (
        <div class="card stack">
          <h2>Could something else explain it?</h2>
          <div class="small">On these days you also more often had <b>{lc(conf.name)}</b> ({Math.round(conf.rateOn * 100)}% vs {Math.round(conf.rateOff * 100)}% of other days). With that held level, the gap is <b>{signed(conf.adjusted, dp)}</b>{conf.adjusted != null && Math.abs(conf.adjusted) < Math.abs(f.rawGap) / 2 ? ', much smaller, so a focused test would help.' : ', so it still holds.'}</div>
        </div>
      )}
      {!focus && (
        <div class="card stack">
          <h2 style={{ margin: 0 }}>Why it isn't simply 99%</h2>
          <div class="small"><b>Similar days count less.</b> {event ? 'Weeks around each event are alike' : build ? 'Weeks around each start or stop are alike' : 'Neighbouring days are alike (habits come in runs, and one night is a lot like the last)'}, so {(f.test + f.other).toLocaleString()} days are worth about <b>{f.worth.toLocaleString()}</b> separate ones.</div>
          <div class="small"><b>Lucky pairs get pulled back.</b> {result.checked.toLocaleString()} pairs are checked, so the biggest gaps are partly luck.{shrunk ? <> The raw gap of {sizeText(f.rawGap, f.unit)} is pulled back to <b>{sizeText(f.gap, f.unit)}</b>.</> : ' This one barely moves.'}</div>
          <div class="small"><b>Size, not just direction.</b> {pct(f.sure)} sure there's some effect; {pct(f.pNotice)} sure it's at least {notice}.</div>
        </div>
      )}
      {!focus && <a class="card between" href={helpsHref(f.outcome)} style={{ color: 'inherit' }}><b>Everything that changes {lc(f.outcomeLabel)}</b><span aria-hidden="true">›</span></a>}
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        {!event && <a class="btn primary" href={focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome)}>Make it a focused test</a>}
        {!event && !f.habit.and && f.kind !== 'body' && <a class="btn" href={focusLink(f.habit, f.outcome).replace('#/tests/new?', '#/tests/exp-new?')}>Plan an experiment</a>}
        <button class="btn" onClick={archive}>{rec?.archivedOn ? 'Restore' : 'Archive'}</button>
      </div>
    </div>
  );
}

const effectWord = (e: Effect) => (e.group === 'confirmed' ? (e.helps ? 'Better' : 'Worse') : e.sure >= 0.95 && e.pNotice < 0.2 ? 'Real but small' : e.sure >= 0.8 ? (e.helps ? 'Leaning better' : 'Leaning worse') : 'No clear change');

/** Every measure the app has, on days with the habit vs without: the old "what else changed" table, each measure linked to everything that changes it. */
function EffectsCard({ effects, main, findingKeys }: { effects: Effect[]; main: string; findingKeys: Set<string> }) {
  const [all, setAll] = useState(false);
  if (!effects.length) return null;
  const rows = [...effects].sort((a, b) => (a.outcome === main ? -1 : b.outcome === main ? 1 : b.pNotice - a.pNotice || b.sure - a.sure));
  const clear = rows.filter((e) => e.outcome === main || e.sure >= 0.8);
  const shown = all ? rows : clear;
  return (
    <div class="card">
      <h2>What else changes on those days</h2>
      <div class="table-wrap"><table class="data effects">
        <thead><tr><th>Measure</th><th class="num">Those days</th><th class="num opt">Others</th><th class="num">Gain</th><th class="num">Notice</th><th class="opt">Read</th></tr></thead>
        <tbody>{shown.map((e) => {
          const dp = dpFor(e);
          const tone = e.sure >= 0.8 && !(e.sure >= 0.95 && e.pNotice < 0.2) ? (e.helps ? 'better' : 'worse') : '';
          return (
            <tr key={e.outcome} class={e.outcome === main ? 'main' : ''}>
              <td><a href={helpsHref(e.outcome)}>{e.outcomeLabel} ›</a>{e.outcome === main && <span class="main-tag">this</span>}{findingKeys.has(e.key) && e.outcome !== main && <> · <a class="small" href={findingHref(e.key)}>finding</a></>}</td>
              <td class="num">{fmt(e.testMean, dp)}</td><td class="num muted opt">{fmt(e.otherMean, dp)}</td>
              <td class={`num read ${tone}`}>{sizeText(e.gap, e.unit)}</td>
              <td class="num">{e.sure >= 0.8 ? pct(e.pNotice) : '–'}</td>
              <td class={`read opt ${tone}`}>{effectWord(e)}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      {clear.length <= 1 && !all && <div class="small">Nothing else clearly changes on those days.</div>}
      {rows.length > clear.length && <button class="btn quiet small-btn" onClick={() => setAll(!all)}>{all ? 'Only the clear ones' : `Show all ${rows.length} measures`}</button>}
      <div class="small muted">Tap a measure to see everything that changes it. Gain is trend-adjusted and pulled back for luck like the main finding; Notice is how sure it's at least the smallest change you'd notice. With this many measures a couple of leanings will be chance, so treat them as leads.</div>
    </div>
  );
}

/** For an amount habit: the outcome by how much you did, and where most of the gain is reached. */
function DoseCard({ f, bins }: { f: Finding; bins: import('../calc/findings').DoseBin[] }) {
  const most = mostGainBy(bins, f.better);
  const key = f.habit.source.slice(6);
  const label = sourceLabelShort(key);
  const W = 600, H = 170, L = 8, R = 8, T = 18, B = 34;
  const max = Math.max(...bins.map((b) => Math.abs(b.gain)), 1e-9);
  const bw = (W - L - R) / bins.length;
  const mid = T + (H - T - B) / 2;
  const hh = (H - T - B) / 2;
  const n = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString() : Math.abs(x) >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
  return (
    <div class="card">
      <h2>{f.outcomeLabel} by {label}</h2>
      <svg viewBox={`0 0 ${W} ${H}`} class="dose" role="img" aria-label={`${f.outcomeLabel} by ${label}, as the change from the lowest amounts`}>
        <line x1={L} x2={W - R} y1={mid} y2={mid} class="base" />
        {bins.map((b, i) => {
          const h = (Math.abs(b.gain) / max) * hh;
          const good = (b.gain > 0) === (f.better === 'higher');
          return (
            <g key={i}>
              <rect x={L + i * bw + 8} width={bw - 16} y={b.gain >= 0 ? mid - h : mid} height={Math.max(1, h)} rx="3" class={`bar${good || b.gain === 0 ? '' : ' neg'}`} />
              <text x={L + i * bw + bw / 2} y={b.gain >= 0 ? mid - h - 4 : mid + h + 12} text-anchor="middle" class="tick">{i === 0 ? 'base' : sizeText(b.gain, f.unit)}</text>
              <text x={L + i * bw + bw / 2} y={H - 16} text-anchor="middle" class="tick">{b.from === b.to ? n(b.from) : `${n(b.from)}–${n(b.to)}`}</text>
              <text x={L + i * bw + bw / 2} y={H - 3} text-anchor="middle" class="tick">{b.days} days</text>
            </g>
          );
        })}
      </svg>
      <div class="small">{most && most !== bins[0] ? <>Most of the gain is reached by about <b>{n(most.from)}</b>; more than that adds little.</> : 'No clear pattern by amount.'}</div>
      <div class="small muted">Days split into five groups of about the same size by {label}, each shown as the change from the lowest group (trend-adjusted).</div>
    </div>
  );
}

/** The same read at several cut-offs, with the one most likely to be noticeable marked. */
function CutoffCard({ f, cuts }: { f: Finding; cuts: Cutoff[] }) {
  const best = bestCutoff(cuts, f.better);
  const label = sourceLabelShort(f.habit.source.slice(6));
  const word = f.habit.rule === 'below' ? 'under' : 'at least';
  const n = (x: number) => (Math.abs(x) >= 1000 ? x.toLocaleString('en-NZ') : String(x));
  const now = Number(f.habit.value);
  return (
    <div class="card">
      <h2>Best cut-off</h2>
      <div class="small">{best ? <>Drawing the line at <b>{word} {n(best.value)}</b> gives the best chance of a change you'd notice ({pct(best.pNotice)}){best.value === now ? ', the cut-off used here.' : <>; this finding uses {n(now)}.</>}</> : 'No cut-off gives a change in the better direction.'}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>{label[0].toUpperCase() + label.slice(1)} {word}</th><th class="num">Gain</th><th class="num">≥ {amountText(f.notice, f.unit)}</th><th class="num opt">Days</th></tr></thead>
        <tbody>{cuts.map((c) => (
          <tr key={c.value} class={best && c.value === best.value ? 'main' : ''}><td>{n(c.value)}{c.value === now && <span class="main-tag">this</span>}</td><td class="num">{sizeText(c.gap, f.unit)}</td><td class="num">{pct(c.pNotice)}</td><td class="num opt">{c.test} vs {c.other}</td></tr>
        ))}</tbody>
      </table></div>
      <div class="small muted">Each row is the same trend-adjusted read with a different line between yes and no days. Picking the best of several flatters it a little, so a focused test at that amount is the real check.</div>
    </div>
  );
}

const sourceLabelShort = (key: string) => lc(sourceLabel(`field:${key}`).replace(/\s*\(.*\)$/, ''));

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
