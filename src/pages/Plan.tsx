import { todayIso } from '../data/dates';
import { nowSerial, runningFast } from '../data/fasts';
import type { Model } from '../data/store';
import { buildPlan, type DayType } from '../calc/plan';
import { median } from '../calc/stats';
import { walkMinutesByDay } from '../calc/oura';
import { activityTargets, strengthLevels } from '../calc/exerciseModel';
import { endOf, progress } from '../calc/experiments';
import { currentFocus } from './Goals';
import { sleepDebt } from '../calc/sleepDebt';

// "Your plan for today" on Today. Self-contained, so it can move on the page.

const BADGE: Record<DayType, { label: string; cls: string }> = {
  push: { label: 'Push day', cls: 'good' },
  normal: { label: 'Normal day', cls: '' },
  easy: { label: 'Easy day', cls: 'warn' },
};

/** Usual bedtime (minutes after noon) from the last 30 Oura nights. */
function bedtime(model: Model): number | null {
  const beds = model.nights.filter((n) => n.from === 'Oura' && n.bed != null).slice(-30).map((n) => (((n.bed! % 1) * 1440 - 720 + 1440) % 1440));
  return median(beds);
}

export function PlanTodayCard({ model }: { model: Model }) {
  const today = todayIso();
  const run = runningFast(model.fasts);
  const plan = buildPlan({
    today,
    oura: model.oura.days,
    byOura: model.oura.byDate,
    workouts: model.oura.workouts,
    walkByDay: walkMinutesByDay(model.oura.workouts),
    byDate: model.byDate,
    strength: strengthLevels(model.exercise, today),
    ...activityTargets(model.exercise, model.settings),
    fastGoalHours: run?.target ?? model.settings.fastGoalHours,
    fastStart: run?.start ?? null,
    fastHours: run ? (nowSerial() - run.start) * 24 : null,
    usualBed: bedtime(model),
  });
  // Running experiments and this week's focus are lines in the plan too.
  const extra: { tag: string; what: string; because: string; href: string }[] = [];
  for (const e of model.experiments) {
    if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today) continue;
    const p = progress(e, model.byDate, today);
    if (p.today == null) continue;
    const mismatch = p.doneToday != null && p.doneToday !== p.today;
    extra.push({
      tag: 'Ex',
      what: `Experiment: ${p.today ? 'ON' : 'OFF'} day, ${p.today ? e.habitName.toLowerCase() : `no ${e.habitName.toLowerCase()}`}`,
      because: `${e.name} · day ${Math.min(p.days + 1, p.total)} of ${p.total} · followed ${p.followed} of ${p.followed + p.missed} logged days${mismatch ? " · today's log doesn't match the plan yet" : ''}`,
      href: `#/tests/exp~${e.id}`,
    });
  }
  const focus = currentFocus(model, today);
  if (focus) extra.push({ tag: 'Fo', what: `Week focus: ${focus}`, because: 'Picked in your Sunday review.', href: '' });
  const debt = sleepDebt(model.oura.days, today);
  if (debt.counted >= 7 && debt.debt >= 3) extra.push({ tag: 'Sd', what: `Sleep debt ${Math.round(debt.debt)} h: aim for bed by your usual time or a little earlier`, because: `Against your need of ${debt.need.hours} h over the last 14 nights. An early night or two pays it back.`, href: '#/trends/sleep' });
  if (!plan && !extra.length) return null;
  // After 6 pm the plan turns into what's left for tonight.
  const evening = new Date().getHours() >= 18;
  const lines = (plan?.lines ?? []).filter((l) => !evening || l.tag === 'Bd' || l.tag === 'Ft');
  const b = plan ? BADGE[plan.type] : null;
  return (
    <div class="card stack plan" style={{ gap: '8px' }}>
      <div class="between"><b>{evening ? 'Tonight' : 'Your plan for today'}</b>{b && <span class={`status-pill ${b.cls}`}>{b.label}</span>}</div>
      {plan?.why && <div class="small muted">{evening ? `From this morning's plan. ${plan.why}` : plan.why}</div>}
      <ul class="plain plan-lines">
        {lines.map((l) => (
          <li key={l.tag}>
            <span class="plan-tag" aria-hidden="true">{l.tag}</span>
            <div><div style={{ fontWeight: 600 }}>{l.what}</div><div class="small muted">{l.because}</div></div>
          </li>
        ))}
        {extra.map((l) => (
          <li key={l.tag + l.what}>
            <span class={`plan-tag${l.tag === 'Ex' ? ' ex' : ''}`} aria-hidden="true">{l.tag}</span>
            {l.href ? <a href={l.href} style={{ color: 'inherit' }}><div style={{ fontWeight: 600 }}>{l.what}</div><div class="small muted">{l.because}</div></a> : <div><div style={{ fontWeight: 600 }}>{l.what}</div><div class="small muted">{l.because}</div></div>}
          </li>
        ))}
      </ul>
      {plan && !evening && <details>
        <summary class="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Activity behind the plan</summary>
        <table class="data" style={{ marginTop: '6px' }}>
          <thead><tr><th></th><th class="num">Yesterday</th><th class="num">7 days</th></tr></thead>
          <tbody>{plan.activity.map((a) => <tr key={a.what}><td>{a.what}</td><td class={`num ${a.dir === 'up' ? 'good' : a.dir === 'down' ? 'warn-ink' : ''}`}><b>{a.yesterday}</b></td><td class="num">{a.week}</td></tr>)}</tbody>
        </table>
        <div class="small muted" style={{ marginTop: '6px' }}>{plan.load} <a href="#/trends/activity">Activity ›</a></div>
      </details>}
    </div>
  );
}
