import { useApp } from '../state';
import { todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { headsUp } from '../calc/today';
import { bodySignals } from '../calc/bodySignals';
import { MiniFast } from './Fast';
import { LearnList, learnRows } from './learnRows';
import { TodoCard } from './TodoCard';

// The blocks of the reorganised Today page, plus the "Right now" block that
// sits in the side menu on wide screens. The To do list itself is in TodoCard.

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
  const { model } = useApp();
  if (!model) return null;
  return (
    <div class="right-now" aria-label="Right now">
      <div class="right-now-label">Right now</div>
      <HeadsUpCard model={model} compact />
      <MiniFast model={model} />
      <TodoCard model={model} compact />
    </div>
  );
}
