import type { Model } from '../data/store';
import { todayIso } from '../data/dates';
import { slowShifts } from '../calc/shifts';
import { shortDate } from '../ui/format';

// "Slow changes" on Insights: lasting steps up or down in body signals, both
// directions, with when each started. Shown only when there is one.

const val = (v: number, dp: number, unit: string) => `${v.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp })}${unit ? ` ${unit}` : ''}`;

export function SlowChangesCard({ model }: { model: Model }) {
  const shifts = slowShifts(model.oura.days, todayIso());
  if (!shifts.length) return null;
  return (
    <div class="card learn">
      <div class="between" style={{ padding: '6px 0 2px' }}><b>Slow changes</b><span class="small muted">lasting 4+ weeks</span></div>
      {shifts.map((s) => (
        <a key={s.id} href={s.href} class="learn-row" style={{ color: 'inherit' }}>
          <div style={{ minWidth: 0 }}>
            <div class="learn-kind">Since the week of {shortDate(s.from)} · {s.weeks} weeks</div>
            <div style={{ fontWeight: 600 }}>{s.label} {s.up ? 'up' : 'down'}, {val(s.before, s.dp, s.unit)} to {val(s.after, s.dp, s.unit)}</div>
          </div>
          <span class={`status-pill ${s.good ? 'good' : 'warn'}`}>{s.good ? 'Better' : 'Worse'}</span>
        </a>
      ))}
      <div class="small muted" style={{ padding: '6px 0 2px' }}>Weekly averages since then against the 8 weeks before. Check what changed around that week: a new habit, supplement or season.</div>
    </div>
  );
}
