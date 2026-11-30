import { useState } from 'preact/hooks';
import type { Model } from '../data/store';
import { todayIso } from '../data/dates';
import { monthReview, nextMonth, prevMonth } from '../calc/monthReview';

// Month in review on Insights: open for the first week of a month (showing
// the month just gone), folded away the rest of the time. Arrows step back.

function Spark({ v }: { v: number[] }) {
  if (v.length < 2) return <span class="spark" />;
  const lo = Math.min(...v), hi = Math.max(...v);
  const W = 64, H = 20;
  const d = v.map((y, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (W - 2) + 1).toFixed(1)},${(H - 2 - ((y - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`).join('');
  return <svg class="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d={d} /></svg>;
}

export function MonthReviewCard({ model }: { model: Model }) {
  const today = todayIso();
  const thisMonth = today.slice(0, 7);
  const [ym, setYm] = useState(prevMonth(thisMonth));
  const r = monthReview(model, ym, today);
  const early = Number(today.slice(8)) <= 7;
  const body = (
    <>
      <div class="between" style={{ margin: '6px 0' }}>
        <button class="btn quiet" onClick={() => setYm(prevMonth(ym))} aria-label="Month before">‹</button>
        <b>{r.title}{ym === thisMonth ? ' so far' : ''}</b>
        <button class="btn quiet" disabled={ym >= thisMonth} onClick={() => setYm(nextMonth(ym))} aria-label="Month after">›</button>
      </div>
      {r.lines.length ? (
        <ul class="plain month-lines">
          {r.lines.map((l) => <li key={l.key}><span class={l.tone}>{l.text}</span><Spark v={l.spark} /></li>)}
        </ul>
      ) : <div class="small muted">Not enough logged that month to say much.</div>}
      <div class="small muted">Against the month before. Small changes are called steady.</div>
    </>
  );
  return early ? (
    <div class="card"><b>Your month in review</b>{body}</div>
  ) : (
    <details class="card"><summary><b>Month in review</b> <span class="small muted">· {r.title}</span></summary>{body}</details>
  );
}
