import type { Model } from '../../data/store';
import type { IsoDate } from '../../data/dates';
import { targetsOn } from '../../data/targets';
import { behindFor, currentTargets, guard, judge, measureFor, statusWord, targetData, targetText, thisWeek } from '../../calc/targets';
import { levelText } from '../../calc/targetMeasures';
import { TONE } from './Review';

/** On Today: what this week's targets still need, and only what has been off for three weeks. */
export function TargetsTodayCard({ model, today }: { model: Model; today: IsoDate }) {
  const targets = currentTargets(model, Number(today.slice(0, 4)), today);
  if (!targets.length) return null;
  const x = targetData(model, today);
  const week = thisWeek(x, targets);
  const behind = behindFor(x, targets);
  const back = guard(x, targets).filter((p) => p.key === 'regain');
  if (!week.length && !behind.length && !back.length) return null;
  return (
    <a class="card stack" href="#/targets" style={{ color: 'inherit', gap: '8px' }}>
      <div class="between"><b>This week's targets</b><span class="small muted">{week.filter((w) => w.done).length} of {week.length} done</span></div>
      {week.length > 0 && (
        <ul class="plain week-lines">
          {week.map((w) => <li key={w.target.id}><span style={{ flex: 1 }}>{levelText(measureFor(x, w.target), w.target)}</span><b class={w.done ? 'good' : ''} style={{ textAlign: 'right', fontWeight: w.done ? 600 : 500 }}>{w.text}</b></li>)}
        </ul>
      )}
      {behind.map((b) => <div key={b.target.id} class="small warn-ink">Behind for {b.weeks} weeks: {targetText(x, b.target)}. Have a look at whether the number still fits ›</div>)}
      {back.map((p) => <div key={p.key} class="small warn-ink">{p.title}. {p.text}</div>)}
    </a>
  );
}

/** In the weekly review: a line per target, by the targets as they were that week. */
export function WeekTargets({ model, week, today }: { model: Model; week: { from: IsoDate; to: IsoDate }; today: IsoDate }) {
  const targets = targetsOn(model.targets, Number(week.to.slice(0, 4)), week.to < today ? week.to : today);
  if (!targets.length) return null;
  const x = targetData(model, today);
  const rows = targets.map((t) => ({ t, v: judge(x, t, targets, week) })).filter((r) => r.v.status !== 'open' || r.v.figure);
  if (!rows.length) return null;
  return (
    <>
      <div class="between" style={{ marginTop: '12px' }}><div class="section-label">Targets</div><a class="small" href="#/targets/review">Month by month ›</a></div>
      <ul class="plain week-lines">
        {rows.map(({ t, v }) => (
          <li key={t.id}>
            <div style={{ flex: 1, minWidth: 0 }}><div>{targetText(x, t)}</div><div class="small muted">{[v.figure, v.note].filter(Boolean).join(' · ')}</div></div>
            <b class={v.status === 'met' ? 'good' : TONE[v.status] ? 'warn-ink' : 'muted'}>{v.status === 'open' ? '' : statusWord(v.status, week.to >= today || (!!t.by && t.by > week.to))}</b>
          </li>
        ))}
      </ul>
    </>
  );
}
