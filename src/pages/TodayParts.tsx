import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { doneCount, headsUp, todayTodo, type TodoItem } from '../calc/today';
import { endOf, progress } from '../calc/experiments';
import { evaluate, VERDICT_LABEL } from '../calc/testEngine';
import { evaluateAlert } from '../calc/testKinds';
import { CheckInForm } from './CheckIn';
import { SuppNowList } from './Supplements';
import { findingHref } from './Findings';
import { findingNews } from './useFindings';
import { WarningRow } from './Warnings';
import { MiniFast } from './Fast';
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

/** One "To do today" list: each thing once, with a tick or a button. */
export function TodoCard({ model }: { model: Model }) {
  const app = useApp();
  const today = todayIso();
  const now = new Date();
  const items = todayTodo(model, today, now.getHours(), now.getHours() * 60 + now.getMinutes());
  const water = quickWater(model, app);
  const [open, setOpen] = useState<'checkin' | 'supps' | null>(() => {
    // Supplements start open while something is left for this time of day.
    const s = items.find((i) => i.key === 'supps');
    return s && !s.done ? 'supps' : null;
  });
  if (!items.length) return null;
  const { done, total } = doneCount(items);
  const toggle = (k: 'checkin' | 'supps') => setOpen(open === k ? null : k);
  const button = (it: TodoItem) => {
    if (it.action === 'checkin') return <button type="button" class={`btn small-btn${it.done || open === 'checkin' ? ' soft' : ' primary'}`} aria-expanded={open === 'checkin'} onClick={() => toggle('checkin')}>{open === 'checkin' ? 'Close' : it.done ? 'Edit' : it.cta}</button>;
    if (it.action === 'supps') return <button type="button" class="btn small-btn" aria-expanded={open === 'supps'} onClick={() => toggle('supps')}>{open === 'supps' ? 'Hide' : 'Show'}</button>;
    if (it.action === 'water') return <button type="button" class="btn small-btn" aria-label={`Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`} onClick={water.add}>+ {water.button.label}</button>;
    if (it.action === 'review') return it.done ? null : <button type="button" class="btn small-btn primary" onClick={() => document.getElementById('your-week')?.scrollIntoView({ behavior: 'smooth' })}>{it.cta}</button>;
    if (it.done || !it.href || !it.cta) return null;
    return <a class="btn small-btn" href={it.href}>{it.cta}</a>;
  };
  return (
    <div class="card todo">
      <div class="between"><b>To do today</b><span class="small muted" style={{ fontWeight: 600 }}>{done} of {total} done</span></div>
      <div class="todo-bar" role="img" aria-label={`${done} of ${total} done`}><div style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <ul class="plain todo-list">
        {items.map((it) => (
          <li key={it.key}>
            <div class="todo-row">
              <Tick on={it.done} />
              {it.href && (!it.action || it.action === 'water') && (it.done || it.action === 'water') ? (
                <a href={it.href} class="todo-text" style={{ color: 'inherit' }}><div class="todo-label">{it.label}</div><div class="small muted">{it.detail}</div></a>
              ) : (
                <div class="todo-text"><div class="todo-label">{it.label}</div><div class="small muted">{it.detail}</div></div>
              )}
              {button(it)}
            </div>
            {it.action === 'checkin' && open === 'checkin' && <div class="todo-open"><CheckInForm model={model} date={today} onSaved={() => setOpen(null)} /></div>}
            {it.action === 'supps' && open === 'supps' && <div class="todo-open"><SuppNowList model={model} /></div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Experiments, running tests, new findings and early warnings in one card. */
export function LearnCard({ model }: { model: Model }) {
  const today = todayIso();
  const rows: { key: string; kind: string; what: string; pill: string; strong?: boolean; href: string }[] = [];
  for (const e of model.experiments) {
    if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today) continue;
    const p = progress(e, model.byDate, today);
    rows.push({ key: `exp-${e.id}`, kind: 'Experiment', what: e.name, pill: `Day ${Math.min(p.days + 1, p.total)} of ${p.total}`, href: `#/tests/exp~${e.id}` });
  }
  for (const t of model.tests) {
    if (t.kind !== 'compare' || !t.start || t.start > today || (t.end && t.end < addDays(today, -7))) continue;
    const r = evaluate(t, model.testByDate, today);
    rows.push({ key: `test-${t.id}`, kind: 'Test running', what: t.name, pill: `${VERDICT_LABEL[r.verdict]} · ${r.test.length} vs ${r.comparison.length}`, href: `#/tests/${t.id}` });
  }
  for (const r of findingNews(model, today)) {
    rows.push({ key: `find-${r.key}`, kind: 'New finding', what: r.name, pill: r.group === 'confirmed' ? 'Worth acting on' : 'Faded', strong: r.group === 'confirmed', href: findingHref(r.key) });
  }
  const warnings = model.tests
    .filter((t) => t.kind === 'alert' && !/done|off/i.test(t.status))
    .map((t) => ({ t, a: evaluateAlert(t, model.testByDate, today) }));
  const order = { rising: 0, maybe: 1, quiet: 2, no_data: 3 };
  warnings.sort((x, y) => order[x.a.state] - order[y.a.state]);
  const count = (st: string) => warnings.filter((w) => w.a.state === st).length;
  const warnLine = [count('rising') && `${count('rising')} rising`, count('maybe') && `${count('maybe')} maybe`, count('quiet') && `${count('quiet')} quiet`].filter(Boolean).join(', ');
  if (!rows.length && !warnings.length) return null;
  return (
    <>
    <div class="section-label" style={{ marginTop: '6px' }}>Tests and findings</div>
    <div class="card learn">
      {rows.map((r) => (
        <a key={r.key} href={r.href} class="learn-row" style={{ color: 'inherit' }}>
          <div style={{ minWidth: 0 }}><div class="learn-kind">{r.kind}</div><div style={{ fontWeight: 600 }}>{r.what}</div></div>
          <span class={`status-pill${r.strong ? ' strong' : ''}`}>{r.pill}</span>
        </a>
      ))}
      {warnings.length > 0 && (
        <details class="learn-row learn-warn">
          <summary><span class="learn-kind">Early warnings</span><span style={{ fontWeight: 600, display: 'block' }}>{warnLine || 'No data yet'}</span></summary>
          <div class="stack" style={{ gap: '10px', marginTop: '8px' }}>
            {warnings.map(({ t, a }) => <WarningRow key={t.id} t={t} a={a} />)}
            <div class="small muted">Last 28 full days against the 28 before. Rising means moving the wrong way by the limit or more and at least 90% sure; Maybe means past the limit but it could still be the usual swings.</div>
          </div>
        </details>
      )}
      <a class="small" href="#/tests" style={{ fontWeight: 600, padding: '10px 0 2px', display: 'block' }}>All tests and findings ›</a>
    </div>
    </>
  );
}

/** Wide screens: heads-up, the fast, to-dos and supplements in the side menu, on every page. */
export function RightNow() {
  const app = useApp();
  const { model } = app;
  if (!model) return null;
  const today = todayIso();
  const now = new Date();
  const all0 = todayTodo(model, today, now.getHours(), now.getHours() * 60 + now.getMinutes());
  const items = all0.filter((i) => !i.uncounted && i.key !== 'supps');
  const supps = all0.find((i) => i.key === 'supps');
  const water = quickWater(model, app);
  const all = [...items, ...(supps ? [supps] : [])];
  const { done, total } = doneCount(all);
  return (
    <div class="right-now" aria-label="Right now">
      <div class="right-now-label">Right now</div>
      <HeadsUpCard model={model} compact />
      <MiniFast model={model} />
      <div class="rn-box">
        <div class="between small" style={{ fontWeight: 600 }}><span>To do today</span><span class="muted">{done} of {total}</span></div>
        {items.map((it) => (
          <div key={it.key} class="between" style={{ gap: '6px' }}>
            <a class="rn-row" href={it.action === 'review' ? '#/today' : it.href ?? '#/today'} style={{ color: 'inherit', flex: 1, minWidth: 0 }}>
              <Tick on={it.done} /><span class={it.done ? 'muted' : ''}>{it.label}</span>
            </a>
            {it.action === 'water' && <button type="button" class="btn small-btn" aria-label={`Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`} onClick={water.add}>+{water.button.ml}</button>}
          </div>
        ))}
      </div>
      {supps && (
        <a class="rn-box between" href="#/supplements" style={{ color: 'inherit' }}>
          <span><b>Supplements</b><span class="small muted" style={{ display: 'block' }}>{supps.detail.replace(/^\d+ of \d+( · )?/, '') || 'Nothing due'}</span></span>
          <span class="small muted" style={{ fontWeight: 600 }}>{supps.detail.match(/^\d+ of \d+/)?.[0]}</span>
        </a>
      )}
    </div>
  );
}
