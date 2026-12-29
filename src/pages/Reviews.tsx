import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { StatusBar } from '../ui/StatusBar';
import { addDays, nowLocal, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { summaryWeek } from '../calc/week';
import { shortDate } from '../ui/format';
import { defaultPeriod, nextPeriod, periodReview, prevPeriod, type Bars, type Period, type PeriodKind } from '../calc/periodReview';
import { WeekReview } from './WeekCard';

// Reviews: week, month, quarter and year on one page, reached from the
// Reviews line on Today and the Reviews button on Insights. Arrows step back.
// Month, quarter and year each take one optional "one thing for next ..." note,
// saved to the Reviews tab (Period column) and shown again on the next one.

export type ReviewKind = 'week' | PeriodKind;
const KINDS: { id: ReviewKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

export function ReviewsPage({ kind: raw }: { kind?: string }) {
  const { model } = useApp();
  const kind: ReviewKind = KINDS.some((k) => k.id === raw) ? (raw as ReviewKind) : 'week';
  return (
    <div class="page" style={{ maxWidth: '760px' }}>
      <h1>Reviews</h1>
      <StatusBar />
      <div class="seg wide" role="group" aria-label="Review length">
        {KINDS.map((k) => <button key={k.id} type="button" aria-pressed={k.id === kind ? 'true' : 'false'} onClick={() => { location.hash = `#/reviews/${k.id}`; }}>{k.label}</button>)}
      </div>
      {!model ? <div class="card muted">Loading…</div> : kind === 'week' ? <WeekPart key="week" model={model} /> : <PeriodPart key={kind} kind={kind} model={model} />}
    </div>
  );
}

function Stepper({ title, onPrev, onNext, nextOff }: { title: string; onPrev: () => void; onNext: () => void; nextOff: boolean }) {
  return (
    <div class="between review-step">
      <button class="btn quiet" type="button" onClick={onPrev} aria-label="Earlier">‹</button>
      <b>{title}</b>
      <button class="btn quiet" type="button" disabled={nextOff} onClick={onNext} aria-label="Later">›</button>
    </div>
  );
}

function WeekPart({ model }: { model: Model }) {
  const today = todayIso();
  const latest = summaryWeek(today);
  const [from, setFrom] = useState(latest.from);
  const week = { from, to: addDays(from, 6) };
  return (
    <>
      <Stepper title={`${shortDate(week.from)} – ${shortDate(week.to)}`} onPrev={() => setFrom(addDays(from, -7))} onNext={() => setFrom(addDays(from, 7))} nextOff={from >= latest.from} />
      <WeekReview model={model} week={week} />
    </>
  );
}

export function Spark({ v }: { v: number[] }) {
  if (v.length < 2) return <span class="spark" />;
  const lo = Math.min(...v), hi = Math.max(...v);
  const W = 64, H = 20;
  const d = v.map((y, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (W - 2) + 1).toFixed(1)},${(H - 2 - ((y - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`).join('');
  return <svg class="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d={d} /></svg>;
}

function MonthBars({ b }: { b: Bars }) {
  const have = b.bars.filter((x) => x.v);
  const lo = Math.min(...have.map((x) => x.v));
  const hi = Math.max(...have.map((x) => x.v));
  return (
    <div class="stack" style={{ gap: '4px', marginTop: '12px' }}>
      <div class="section-label">{b.label}</div>
      <div class="review-bars" role="img" aria-label={`${b.label}: ${have.map((x) => `${x.label} ${x.v.toLocaleString('en-NZ')}`).join(', ')}`}>
        {b.bars.map((x, i) => (
          <div key={i} title={x.v ? `${x.label}: ${x.v.toLocaleString('en-NZ')}` : `${x.label}: no data`}>
            <div class="bar-a"><i class={x.best ? 'best' : ''} style={{ height: x.v ? `${25 + (75 * (x.v - lo)) / (hi - lo || 1)}%` : '0' }} /></div>
            <span>{x.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const NEXT: Record<PeriodKind, string> = { month: 'next month', quarter: 'next quarter', year: 'next year' };
const THIS: Record<PeriodKind, string> = { month: 'this month', quarter: 'this quarter', year: 'this year' };

function PeriodPart({ kind, model }: { kind: PeriodKind; model: Model }) {
  const today = todayIso();
  const [p, setP] = useState(() => defaultPeriod(kind, today));
  const r = periodReview(model, p, today);
  const soFar = p.to >= today;
  const aim = model.reviews.find((x) => x.period === kind && x.week === r.prev.from && x.focus);
  return (
    <>
      <Stepper title={`${p.title}${soFar ? ' so far' : ''}`} onPrev={() => setP(prevPeriod(p))} onNext={() => setP(nextPeriod(p))} nextOff={nextPeriod(p).from > today} />
      <div class="card week">
        <div class="week-top">
          <div class="week-kicker">Your {kind} · against {r.prev.kind === 'year' ? r.prev.title : r.prev.kind === 'quarter' ? r.prev.title : r.prev.short}</div>
          <div class="week-head">{r.headline}</div>
          {aim && <div class="small">You aimed to: {aim.focus}</div>}
        </div>
        {r.lines.length ? (
          <ul class="plain month-lines" style={{ marginTop: '8px' }}>
            {r.lines.map((l) => <li key={l.key}><span class={l.tone}>{l.text}</span><Spark v={l.spark} /></li>)}
          </ul>
        ) : <div class="small muted" style={{ marginTop: '10px' }}>Not enough logged {soFar ? `${THIS[kind]} yet` : 'then'} to say much.</div>}
        {r.bars.map((b) => <MonthBars key={b.label} b={b} />)}
        {r.happened.length > 0 && (
          <>
            <div class="section-label" style={{ marginTop: '12px' }}>New {THIS[kind]}</div>
            <ul class="plain month-lines">{r.happened.map((h) => <li key={h}><span>{h}</span></li>)}</ul>
          </>
        )}
        {kind === 'month' && model.targets.some((t) => t.year === Number(p.from.slice(0, 4))) && <a class="small" href="#/targets/review" style={{ display: 'block', marginTop: '12px', fontWeight: 600 }}>How your targets did, month by month ›</a>}
        {r.goals.length > 0 && <div class="banner" style={{ marginTop: '12px' }}><b>Goals:</b> {r.goals.join(' · ')}</div>}
        {r.past.length > 0 && (
          <>
            <div class="section-label" style={{ marginTop: '12px' }}>Against past journeys</div>
            <ul class="plain month-lines">{r.past.map((h) => <li key={h}><span>{h}</span></li>)}</ul>
          </>
        )}
        <div class="small muted" style={{ marginTop: '8px' }}>Against the {kind} before. Small changes are called steady.</div>
      </div>
      <NextNote key={p.key} model={model} p={p} />
    </>
  );
}

/** "One thing for next month": optional, saved to the Reviews tab. */
function NextNote({ model, p }: { model: Model; p: Period }) {
  const { saveReview, toast } = useApp();
  const saved = model.reviews.find((x) => x.period === p.kind && x.week === p.from);
  const [text, setText] = useState(saved?.focus ?? '');
  const [editing, setEditing] = useState(!saved?.focus);
  const [busy, setBusy] = useState(false);
  if (!editing && saved?.focus) {
    return (
      <div class="card between">
        <span><b>One thing for {NEXT[p.kind]}:</b> {saved.focus}</span>
        <button class="btn" type="button" onClick={() => setEditing(true)}>Change</button>
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    try {
      await saveReview({ week: p.from, period: p.kind, saved: nowLocal(), onTrack: saved?.onTrack ?? '', inTheWay: saved?.inTheWay ?? [], focus: text.trim(), note: saved?.note ?? '' });
      toast('Saved');
      setEditing(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="card stack" style={{ gap: '8px' }}>
      <label class="field"><span><b>One thing for {NEXT[p.kind]}</b> <span class="small muted">(optional)</span></span>
        <input type="text" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} placeholder="e.g. Back to 8,000 steps a day" />
      </label>
      <button class="btn primary" type="button" disabled={busy || !text.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      <div class="small muted">Saved in the Reviews tab, and shown at the top of the next {p.kind}'s review.</div>
    </div>
  );
}
