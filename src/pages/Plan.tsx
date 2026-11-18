import { todayIso } from '../data/dates';
import { nowSerial, runningFast } from '../data/fasts';
import type { Model } from '../data/store';
import { buildPlan, type DayType } from '../calc/plan';
import { median } from '../calc/stats';
import { walkMinutesByDay } from '../calc/oura';
import { strengthFor } from '../calc/summary';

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
    strength: strengthFor(model.days, today, model.cols.exercises.map((e) => e.def)),
    walkTargetMin: model.settings.walkTargetMin,
    stepsTarget: model.settings.stepsTarget,
    fastGoalHours: run?.target ?? model.settings.fastGoalHours,
    fastStart: run?.start ?? null,
    fastHours: run ? (nowSerial() - run.start) * 24 : null,
    usualBed: bedtime(model),
  });
  if (!plan) return null;
  const b = BADGE[plan.type];
  return (
    <div class="card stack plan" style={{ gap: '8px' }}>
      <div class="between"><b>Your plan for today</b><span class={`status-pill ${b.cls}`}>{b.label}</span></div>
      {plan.why && <div class="small muted">{plan.why}</div>}
      <ul class="plain plan-lines">
        {plan.lines.map((l) => (
          <li key={l.tag}>
            <span class="plan-tag" aria-hidden="true">{l.tag}</span>
            <div><div style={{ fontWeight: 600 }}>{l.what}</div><div class="small muted">{l.because}</div></div>
          </li>
        ))}
      </ul>
      <details>
        <summary class="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Activity behind the plan</summary>
        <table class="data" style={{ marginTop: '6px' }}>
          <thead><tr><th></th><th class="num">Yesterday</th><th class="num">7 days</th></tr></thead>
          <tbody>{plan.activity.map((a) => <tr key={a.what}><td>{a.what}</td><td class={`num ${a.dir === 'up' ? 'good' : a.dir === 'down' ? 'warn-ink' : ''}`}><b>{a.yesterday}</b></td><td class="num">{a.week}</td></tr>)}</tbody>
        </table>
        <div class="small muted" style={{ marginTop: '6px' }}>{plan.load} <a href="#/trends/activity">Activity ›</a></div>
      </details>
    </div>
  );
}
