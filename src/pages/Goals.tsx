import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso, weekStart } from '../data/dates';
import type { Model } from '../data/store';
import { IN_THE_WAY } from '../data/reviews';
import { chosenGoals, focusOptions, goalStatus, weekGoal } from '../calc/goals';
import { summaryWeek } from '../calc/week';
import { activityTargets } from '../calc/exerciseModel';

// Goals on Today, and the Sunday review that sits in the weekly summary.

/** The focus picked in the latest review, shown all of the next week. */
export function currentFocus(model: Model, today = todayIso()): string | null {
  const lastWeek = addDays(weekStart(today), -7);
  const r = [...model.reviews].reverse().find((x) => !x.period && x.week >= lastWeek && x.focus);
  return r?.focus ?? null;
}

/** Goals on Today. `top` (the weight chart) sits above the bars; the week's focus is a line in the plan. */
export function GoalsCard({ model, top }: { model: Model; top?: preact.ComponentChildren }) {
  const today = todayIso();
  const gs = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
  const goals = chosenGoals(gs).map((k) => goalStatus(k, model, gs, today)).filter((g) => g != null);
  if (!goals.length && !top) return null;
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <div class="between"><b>Your goals</b><a class="small" href="#/setup">Edit</a></div>
      {top}
      {goals.map((g) => (
        <div key={g.kind} class="stack" style={{ gap: '6px' }}>
          <div class="between" style={{ gap: '8px' }}><span style={{ fontWeight: 600 }}>{g.name}</span><span class="small muted">{g.by}</span></div>
          <div class="progress"><div style={{ width: `${Math.round(g.progress * 100)}%`, background: g.onTrack === false ? 'var(--goal)' : undefined }} /></div>
          <div class="between small"><span class="muted">{g.now}</span><span class={g.onTrack ? 'good' : g.onTrack === false ? 'warn-ink' : 'muted'} style={{ fontWeight: 600 }}>{g.pace}</span></div>
        </div>
      ))}
    </div>
  );
}

/** Two minutes on Sunday: how the goals went, what got in the way, one focus for next week. */
export function SundayReview({ model }: { model: Model }) {
  const { saveReview, toast } = useApp();
  const today = todayIso();
  const week = summaryWeek(today);
  const saved = model.reviews.find((r) => !r.period && r.week === week.from);
  const gs = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
  const goals = chosenGoals(gs).map((k) => weekGoal(k, model, gs, week, today)).filter((g) => g != null);
  const options = focusOptions(goals, null);
  const [inTheWay, setInTheWay] = useState<string[]>(saved?.inTheWay ?? []);
  const [focus, setFocus] = useState<string>(saved?.focus ?? options[0] ?? '');
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!saved);
  if (!goals.length) return null;
  const onTrack = goals.filter((g) => g.onTrack).length;
  if (!editing && saved) {
    return (
      <div class="banner between" style={{ marginTop: '12px' }}>
        <span><b>Review saved.</b> Focus next week: {saved.focus || 'none picked'}.</span>
        <button class="btn" type="button" onClick={() => setEditing(true)}>Change</button>
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    try {
      await saveReview({ week: week.from, period: '', saved: new Date().toISOString().slice(0, 16).replace('T', ' '), onTrack: `${onTrack} of ${goals.length}`, inTheWay, focus: own.trim() || focus, note: '' });
      toast('Review saved');
      setEditing(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ gap: '10px', marginTop: '12px' }}>
      <div class="section-label">Sunday review · {onTrack} of {goals.length} goals on track</div>
      <ul class="plain week-lines">
        {goals.map((g) => <li key={g.kind}><span style={{ flex: 1 }}>{g.text}</span><b class={g.onTrack ? 'good' : g.onTrack === false ? 'warn-ink' : ''}>{g.onTrack ? 'on track' : g.onTrack === false ? 'behind' : ''}</b></li>)}
      </ul>
      <div class="small muted">What got in the way? (tap any)</div>
      <div class="chips">
        {IN_THE_WAY.map((w) => {
          const on = inTheWay.includes(w);
          return <button key={w} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => setInTheWay(on ? inTheWay.filter((x) => x !== w) : [...inTheWay, w])}>{w}</button>;
        })}
      </div>
      <div class="small muted">One focus for next week</div>
      <div class="chips">
        {options.map((o) => <button key={o} type="button" class="chip" aria-pressed={!own && focus === o ? 'true' : 'false'} onClick={() => { setFocus(o); setOwn(''); }}>{o}</button>)}
      </div>
      <label class="field">Or your own<input type="text" value={own} onInput={(e) => setOwn((e.target as HTMLInputElement).value)} placeholder="e.g. Pack lunch on work days" /></label>
      <button class="btn primary block" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save review'}</button>
      <div class="small muted">Saved to a Reviews tab in your sheet. Your focus shows on Today all next week.</div>
    </div>
  );
}
