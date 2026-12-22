import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { WHEN_FROM, WHEN_LABEL, doneCount, headsUp, todayTodo, type TodoItem, type TodoWhen } from '../calc/today';
import { bodySignals } from '../calc/bodySignals';
import { CheckInForm } from './CheckIn';
import { SuppNowList } from './Supplements';
import { MiniFast } from './Fast';
import { LearnList, learnRows } from './learnRows';
import { quickWater } from './DrinksCard';

// The blocks of the reorganised Today page, plus the "Right now" block that
// sits in the side menu on wide screens. Heads-up and To do read calc/today.

const Tick = ({ on }: { on: boolean }) => (
  <span class={`todo-dot${on ? ' on' : ''}`} aria-hidden="true">
    {on && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
  </span>
);

/** Only when something needs a look: BP over your limit, a rising early warning, unmatched sheet columns. */
export function HeadsUpCard({ model, compact }: { model: Model; compact?: boolean }) {
  const list = headsUp(model, todayIso());
  if (!list.length) return null;
  return (
    <div class={`heads-up${compact ? ' compact' : ''}`}>
      <div class="heads-up-label">Heads-up{compact ? ` · ${list.length}` : ''}</div>
      {list.map((h) => (
        <a key={h.key} href={h.href} class="between" style={{ color: 'inherit', gap: '8px' }}>
          <span><b>{h.title}</b>{compact ? '' : ` ${h.text}`}</span>
          <span aria-hidden="true">›</span>
        </a>
      ))}
    </div>
  );
}

/** One "To do today" list, in morning, daytime and evening groups; a finished group folds to one line. */
export function TodoCard({ model }: { model: Model }) {
  const app = useApp();
  const today = todayIso();
  const now = new Date();
  const hour = now.getHours();
  const items = todayTodo(model, today, hour, hour * 60 + now.getMinutes());
  const water = quickWater(model, app);
  const [open, setOpen] = useState<string | null>(() => {
    // The supplements for now start open while something is left.
    const s = items.find((i) => i.action === 'supps' && !i.done && !i.later);
    return s ? s.key : null;
  });
  const [unfold, setUnfold] = useState<TodoWhen | null>(null);
  if (!items.length) return null;
  const { done, total } = doneCount(items);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const button = (it: TodoItem) => {
    if (it.action === 'checkin') return <button type="button" class={`btn small-btn${it.done || open === it.key || it.later ? ' soft' : ' primary'}`} aria-expanded={open === it.key} onClick={() => toggle(it.key)}>{open === it.key ? 'Close' : it.done ? 'Edit' : it.cta}</button>;
    if (it.action === 'supps') return it.later && open !== it.key ? null : <button type="button" class="btn small-btn" aria-expanded={open === it.key} onClick={() => toggle(it.key)}>{open === it.key ? 'Hide' : 'Show'}</button>;
    if (it.action === 'water') return <button type="button" class="btn small-btn" aria-label={`Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`} onClick={water.add}>+ {water.button.label}</button>;
    if (it.action === 'review') return it.done ? null : <a class="btn small-btn primary" href="#/reviews/week">{it.cta}</a>;
    if (it.done || !it.href || !it.cta) return null;
    return <a class="btn small-btn" href={it.href}>{it.cta}</a>;
  };
  const row = (it: TodoItem) => (
    <li key={it.key} class={it.later ? 'todo-later' : undefined}>
      <div class="todo-row">
        <Tick on={it.done} />
        {it.href && (!it.action || it.action === 'water') && (it.done || it.action === 'water') ? (
          <a href={it.href} class="todo-text" style={{ color: 'inherit' }}><div class="todo-label">{it.label}</div><div class="small muted">{it.detail}</div></a>
        ) : (
          <div class="todo-text"><div class="todo-label">{it.label}</div><div class="small muted">{it.detail}</div></div>
        )}
        {button(it)}
      </div>
      {it.action === 'checkin' && open === it.key && <div class="todo-open"><CheckInForm model={model} date={today} part={it.part} onSaved={() => setOpen(null)} /></div>}
      {it.action === 'supps' && open === it.key && <div class="todo-open"><SuppNowList model={model} slot={it.slot} /></div>}
    </li>
  );
  const groups = (['morning', 'day', 'evening'] as TodoWhen[]).map((w) => ({ w, rows: items.filter((i) => (i.when ?? 'day') === w) })).filter((g) => g.rows.length);
  return (
    <div class="card todo">
      <div class="between"><b>To do today</b><span class="small muted" style={{ fontWeight: 600 }}>{done} of {total} done</span></div>
      <div class="todo-bar" role="img" aria-label={`${done} of ${total} done`}><div style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      {groups.map(({ w, rows }) => {
        const allDone = rows.every((r) => r.done || r.uncounted);
        const nowGroup = hour >= WHEN_FROM[w] && (w === 'evening' || hour < WHEN_FROM[w === 'morning' ? 'day' : 'evening']);
        const folded = allDone && unfold !== w && !rows.some((r) => open === r.key);
        return (
          <div key={w} class="todo-group">
            <div class={`todo-group-label${nowGroup ? ' now' : ''}`}>{WHEN_LABEL[w]}{allDone ? ' · done' : nowGroup ? ' · now' : ''}</div>
            {folded ? (
              <button type="button" class="todo-fold" onClick={() => setUnfold(w)}>
                <Tick on />
                <span class="small muted">{rows.map((r) => r.label.replace(/^Supplements · /, 'Supplements ')).join(' · ')}</span>
              </button>
            ) : (
              <ul class="plain todo-list">{rows.map(row)}</ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Last night's body signals in one line: how many are in your usual range, and which aren't. */
export function BodySignalsCard({ model }: { model: Model }) {
  const today = todayIso();
  const b = bodySignals(model.oura.days, today);
  if (!b) return null;
  const inside = b.signals.length - b.outside.length;
  return (
    <a class="card between body-signals" href={`#/day/${b.date}`} style={{ color: 'inherit' }}>
      <span style={{ minWidth: 0 }}>
        <b>{b.outside.length ? `${inside} of ${b.signals.length} body signals in your usual range` : `All ${b.signals.length} body signals in your usual range`}</b>
        <span class="small muted" style={{ display: 'block' }}>
          {b.date === today ? 'Last night' : 'The night before last'}
          {b.outside.map((s) => <span key={s.label}> · <span class={s.good ? 'good' : 'warn-ink'}>{s.label} {s.text}</span> ({s.where === 'low' ? 'low' : 'high'} for you, usual {s.usual})</span>)}
        </span>
      </span>
      <span aria-hidden="true">›</span>
    </a>
  );
}

/** Tests and findings on Today: only high-importance ones, at most 2; otherwise one line. */
export function LearnCard({ model }: { model: Model }) {
  const today = todayIso();
  const rows = learnRows(model, today);
  if (!rows.length) return null;
  const high = rows.filter((r) => r.level === 'high').slice(0, 2);
  const running = rows.filter((r) => r.kind === 'Experiment' || r.kind === 'Test running').length;
  const rest = rows.length - high.length;
  return (
    <div class="card learn">
      <div class="between" style={{ padding: '6px 0 2px' }}>
        <b>Tests and findings</b>
        <a class="small" href="#/insights" style={{ fontWeight: 600 }}>All ›</a>
      </div>
      {high.length ? <LearnList rows={high} /> : (
        <div class="small muted" style={{ padding: '6px 0' }}>{[running ? `${running} running` : '', 'nothing important new'].filter(Boolean).join(' · ')}</div>
      )}
      {high.length > 0 && rest > 0 && <div class="small muted" style={{ paddingTop: '8px' }}>{rest} more, lower importance, on Insights.</div>}
    </div>
  );
}

/** Wide screens: heads-up, the fast, to-dos and supplements in the side menu, on every page. */
export function RightNow() {
  const app = useApp();
  const { model } = app;
  if (!model) return null;
  const today = todayIso();
  const now = new Date();
  const hour = now.getHours();
  const all = todayTodo(model, today, hour, hour * 60 + now.getMinutes());
  const water = quickWater(model, app);
  const { done, total } = doneCount(all);
  // Every To do row, grouped like Today, so each one can be tapped from here.
  const groups = (['morning', 'day', 'evening'] as TodoWhen[]).map((w) => ({ w, rows: all.filter((i) => (i.when ?? 'day') === w) })).filter((g) => g.rows.length);
  const hrefOf = (it: TodoItem) =>
    it.action === 'checkin' ? `#/quick/checkin${it.part ? `/${it.part}` : ''}`
    : it.action === 'supps' ? '#/supplements'
    : it.action === 'review' ? '#/reviews/week'
    : it.href ?? '#/today';
  return (
    <div class="right-now" aria-label="Right now">
      <div class="right-now-label">Right now</div>
      <HeadsUpCard model={model} compact />
      <MiniFast model={model} />
      <div class="rn-box">
        <div class="between small" style={{ fontWeight: 600 }}><span>To do today</span><span class="muted">{done} of {total}</span></div>
        {groups.map(({ w, rows }) => (
          <div key={w}>
            {groups.length > 1 && <div class="rn-group">{WHEN_LABEL[w]}</div>}
            {rows.map((it) => (
              <div key={it.key} class="between" style={{ gap: '6px' }}>
                <a class={`rn-row${it.later && !it.done ? ' rn-later' : ''}`} href={hrefOf(it)} style={{ color: 'inherit', flex: 1, minWidth: 0 }}>
                  <Tick on={it.done} />
                  <span class={it.done ? 'muted' : ''}>{it.label}{it.later && !it.done && <span class="small muted"> · {it.later}</span>}</span>
                </a>
                {it.action === 'water' && <button type="button" class="btn small-btn" aria-label={`Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`} onClick={water.add}>+{water.button.ml}</button>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
