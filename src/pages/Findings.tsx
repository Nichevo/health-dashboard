import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived, newTestId, type TestDef } from '../data/tests';
import type { FindingRecord } from '../data/findings';
import { MAX_ACTIVE_PAIRS, confounder, prepare, readPair, starterPairs, suggestPairs, type Finding, type Habit } from '../calc/findings';
import { OUTCOMES } from '../calc/testEngine';
import { fmt, shortDate, signed } from '../ui/format';
import { AnswerText, historyAnswer, sourceLabel } from './testViews';
import { findingName, habitsFor, useFindings } from './useFindings';

// The Findings tab: natural tests the app runs by itself, combinations you
// watch, history questions, and an archive where nothing is lost.

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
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
  return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> on those days vs <b>${fmt(f.otherMean, dp)}${u}</b> on others (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
}

/** New test, filled in from a finding. */
export function focusLink(h: Habit, outcome: string): string {
  const q = new URLSearchParams({ name: h.name, source: h.source, rule: h.rule, value: h.value, outcome });
  return `#/tests/new?${q.toString()}`;
}

export const findingHref = (key: string) => `#/tests/f~${encodeURIComponent(key)}`;

function FindingCard({ f, onArchive }: { f: Finding; onArchive: (f: Finding) => void }) {
  const focus = f.group === 'focus';
  return (
    <div class="card stack finding-card" style={{ gap: '6px' }}>
      <a href={findingHref(f.key)} class="finding-main" style={{ color: 'inherit' }}>
        <BigPct sure={focus ? null : f.sure} label={focus ? "can't tell" : 'sure'} />
        <div class="stack" style={{ gap: '6px', minWidth: 0, flex: 1 }}>
          <div class="between" style={{ alignItems: 'flex-start' }}><b>{findingName(f)}</b><span class={`status-pill ${GROUP_PILL[f.group]}`}>{GROUP_LABEL[f.group]}</span></div>
          <div class="small"><AnswerText text={findingLine(f)} /></div>
          {!focus && <ConfBar sure={f.sure} />}
          {!focus && <div class="small muted"><span class={f.helps ? 'good' : 'bad'}>{f.helps ? 'Better' : 'Worse'} on those days</span> · {f.test} vs {f.other} days{f.change ? ` · ${CHANGE_TEXT[f.change]}` : ''}</div>}
        </div>
      </a>
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        {(focus || f.group === 'building' || f.group === 'faded') && <a class="btn small-btn" href={focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome)}>Make it a focused test</a>}
        <button class="btn small-btn quiet" onClick={() => onArchive(f)}>Archive</button>
      </div>
    </div>
  );
}

export function FindingsTab() {
  const { model, saveFindings, addTests, toast } = useApp();
  const result = useFindings();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayIso();
  const p = useMemo(() => (model && result ? prepare(model.testByDate, today) : null), [model, result, today]);
  if (!model) return null;
  if (!result) return <div class="card muted">Working out findings from all your years… This happens once a day.</div>;

  const archived = new Map(model.findings.filter((r) => r.archivedOn).map((r) => [r.key, r]));
  const live = result.findings.filter((f) => !archived.has(f.key));
  const by = (g: Finding['group']) => live.filter((f) => f.group === g);
  const building = by('building');
  const shownBuilding = more ? building : building.slice(0, 8);
  const history = model.tests.filter((t) => t.kind === 'history' && !isArchived(t));
  const pairs = model.tests.filter((t) => t.kind === 'pair' && !isArchived(t));
  const archivedPairs = model.tests.filter((t) => t.kind === 'pair' && isArchived(t));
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
    const room = MAX_ACTIVE_PAIRS - pairs.length;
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
      {list.map((f) => <FindingCard key={f.key} f={f} onArchive={archive} />)}
    </div>
  ) : null;

  return (
    <>
      <div class="small muted">Natural tests, checked by the app every day: each habit you log against {result.checked > 0 ? 'every outcome' : 'each outcome'}, over all your years. The % is how sure it is. {result.checked} pairs checked, so a few Building ones will be chance; Confirmed needs 99% and to hold in two separate periods.</div>
      {section('Confirmed', by('confirmed'))}
      {building.length > 0 && (
        <div class="stack">
          <div class="section-label">Building ({building.length})</div>
          {shownBuilding.map((f) => <FindingCard key={f.key} f={f} onArchive={archive} />)}
          {building.length > 8 && <button class="btn quiet" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${building.length - 8} more`}</button>}
        </div>
      )}
      {section('Needs a focused test', by('focus'), "Habits you almost always (or almost never) do. Natural days can't tell what they do, so a short on/off test is the only way.")}

      <div class="stack">
        <div class="section-label">Combinations ({pairs.length} of {MAX_ACTIVE_PAIRS})</div>
        {pairs.map((t) => p && <PairCard key={t.id} t={t} p={p} />)}
        {!pairs.length && (
          <div class="card stack" style={{ gap: '8px' }}>
            <span>Watch two habits together, like a long fast with low carbs. A starter set of pairs with a known reason to work together is ready.</span>
            <button class="btn primary" disabled={busy} onClick={() => addPairs(starterPairs(model.settings, model.cols.supplements.map((c) => c.name)))}>{busy ? 'Adding…' : 'Add the starter pairs'}</button>
          </div>
        )}
        {suggestions.map((s) => (
          <div class="card stack" key={`${s.a.source}+${s.b.source}`} style={{ gap: '6px' }}>
            <b>Try them together? {s.a.name} and {lc(s.b.name)}</b>
            <span class="small muted">Both look good for {lc(OUTCOMES.find((o) => o.id === s.outcome)?.label ?? s.outcome)} on their own, and you've done both on {s.together} days.</span>
            <button class="btn small-btn" disabled={busy} onClick={() => addPairs([{ name: `${s.a.name} and ${lc(s.b.name)}`, a: [s.a.source, s.a.rule, s.a.value], b: [s.b.source, s.b.rule, s.b.value], outcome: s.outcome, better: OUTCOMES.find((o) => o.id === s.outcome)?.better ?? 'higher' }])}>Watch this pair</button>
          </div>
        ))}
      </div>

      {history.length > 0 && (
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
      {!live.length && !pairs.length && <div class="card muted">No findings yet. They need at least 15 days with and 15 without a habit, with the outcome recorded.</div>}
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
  const back = <a href="#/tests" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Findings</a>;
  if (!model || !result || !p) return <div class="page">{back}<div class="card muted">Working out findings…</div></div>;
  const f = result.findings.find((x) => x.key === key);
  const rec = model.findings.find((r) => r.key === key);
  if (!f) return <div class="page">{back}<div class="card muted">{rec ? `${rec.name}: no longer a finding with today's data.` : 'Finding not found.'}</div></div>;
  const conf = confounder(p, f, habitsFor(model));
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
        <div class="tag">{GROUP_LABEL[f.group]}</div>
        <div class="title">{f.group === 'focus' ? 'Natural days can’t tell' : f.helps ? `${f.habit.name} helps` : `Better without: ${lc(f.habit.name)}`}</div>
        <div class="line"><AnswerText text={findingLine(f)} /></div>
      </div>
      {f.group !== 'focus' && (
        <div class="card stack">
          <div class="finding-main"><BigPct sure={f.sure} /><div><b>{pctText(f.sure)} sure</b> that days you {f.habit.phrase} come out {f.helps ? 'better' : 'worse'} on {lc(f.outcomeLabel)}, from {f.test + f.other} days.</div></div>
          <ConfBar sure={f.sure} />
        </div>
      )}
      <div class="card">
        <h2>Then and now</h2>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Period</th><th class="opt">Dates</th><th class="num">Gap</th><th class="num">Days</th></tr></thead>
          <tbody>{f.eras.map((e) => (
            <tr key={e.label}><td>{e.label}</td><td class="opt muted">{shortDate(e.from)} {e.from.slice(2, 4)} – {shortDate(e.to)} {e.to.slice(2, 4)}</td><td class="num">{signed(e.gap, dp)}</td><td class="num">{e.test} vs {e.other}</td></tr>
          ))}</tbody>
        </table></div>
        <div class="small">{f.change ? `Lately the effect is ${CHANGE_TEXT[f.change]}.` : 'Not enough days in both periods to compare them yet.'}</div>
        <div class="small muted">Gap is trend-adjusted: each day against your own 28 days before. A focused test on this habit and outcome adds its own row and counts towards the %.</div>
      </div>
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
