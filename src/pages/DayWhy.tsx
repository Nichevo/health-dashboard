import { useApp } from '../state';
import type { IsoDate } from '../data/dates';
import type { DayNumber } from '../calc/dayView';
import { explainDay } from '../calc/explain';
import { sizeText } from '../calc/effect';
import { useFindings } from './useFindings';
import { findingHref } from './Findings';

// "Why was this day like this?" on the one-day view: for each body signal
// outside your usual range, what your findings say about what you did.

const dp = (n: number) => (Math.abs(n) < 20 ? 1 : 0);

export function DayWhy({ date, rows }: { date: IsoDate; rows: DayNumber[] }) {
  const { model } = useApp();
  const result = useFindings();
  if (!model || !result) return null;
  const all = explainDay(rows, result.findings, model.byDate, date);
  if (!all.length) return null;
  return (
    <div class="card">
      <div class="card-title"><h2>Why was this day like this?</h2></div>
      <div class="stack" style={{ gap: '12px' }}>
        {all.map((e) => {
          const unit = rows.find((r) => r.label === e.label)?.text.replace(/^[\d.,\s−-]+/, '') ?? '';
          const left = e.off - e.explained;
          const done = e.reasons.filter((r) => r.done);
          return (
            <div key={e.label}>
              <div><b>{e.label} {e.off > 0 ? 'higher' : 'lower'} than usual</b> <span class="small muted">· {e.value.toFixed(dp(e.value))} against a usual middle of {e.usualMid.toFixed(dp(e.usualMid))} ({e.off > 0 ? '+' : '−'}{Math.abs(e.off).toFixed(dp(e.off))}{unit ? ` ${unit}` : ''})</span></div>
              {e.reasons.length ? (
                <ul class="plain why-list">
                  {e.reasons.map((r) => (
                    <li key={r.key}>
                      <a href={findingHref(r.key)}>{r.text}</a>
                      <span class={`small ${r.done ? (r.helps ? 'good' : 'warn-ink') : 'muted'}`}>{r.done ? `usually ${sizeText(r.gap, unit)}` : 'would usually push the other way'}</span>
                    </li>
                  ))}
                </ul>
              ) : <div class="small muted">None of your findings so far explain this one.</div>}
              {done.length > 0 && <div class="small muted">Together these usually account for {sizeText(e.explained, unit)}. {Math.abs(left) >= Math.abs(e.off) * 0.25 ? `About ${sizeText(left, unit)} isn't explained by anything you logged.` : 'That covers most of it.'}</div>}
            </div>
          );
        })}
      </div>
      <div class="small muted" style={{ marginTop: '8px' }}>Only uses findings that are Worth acting on or Real but small, for the day before (sleep, HRV, readiness) or the same day. Sizes are usual effects, not exact.</div>
    </div>
  );
}
