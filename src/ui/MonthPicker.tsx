import { useState } from 'preact/hooks';
import { addDays, weekStart, type IsoDate } from '../data/dates';

// A small month grid for jumping straight to a day. Days with something
// recorded are marked; future days can't be picked.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthOf = (d: IsoDate) => d.slice(0, 7);
export function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + by;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Monday-first weeks covering the month, as dates (outside days included). */
export function monthGrid(ym: string): IsoDate[] {
  const first = `${ym}-01`;
  const start = weekStart(first);
  const out: IsoDate[] = [];
  for (let d = start; ; d = addDays(d, 1)) {
    if (out.length % 7 === 0 && out.length && monthOf(d) !== ym) break;
    out.push(d);
  }
  return out;
}

export function MonthPicker({ value, today, has, onPick }: { value: IsoDate; today: IsoDate; has: (d: IsoDate) => boolean; onPick: (d: IsoDate) => void }) {
  const [ym, setYm] = useState(monthOf(value));
  const [y, m] = ym.split('-').map(Number);
  const canNext = ym < monthOf(today);
  return (
    <div class="month-picker">
      <div class="between">
        <button class="btn quiet" onClick={() => setYm(shiftMonth(ym, -12))} aria-label="Year before">«</button>
        <button class="btn quiet" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Month before">‹</button>
        <b>{MONTHS[m - 1]} {y}</b>
        <button class="btn quiet" disabled={!canNext} onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Month after">›</button>
        <button class="btn quiet" disabled={!canNext} onClick={() => setYm(shiftMonth(ym, 12) > monthOf(today) ? monthOf(today) : shiftMonth(ym, 12))} aria-label="Year after">»</button>
      </div>
      <div class="mp-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={`h${i}`} class="mp-head">{d}</span>)}
        {monthGrid(ym).map((d) => {
          const out = monthOf(d) !== ym;
          const future = d > today;
          const cls = `mp-day${out ? ' out' : ''}${has(d) ? ' has' : ''}${d === value ? ' on' : ''}${d === today ? ' today' : ''}`;
          return (
            <button key={d} class={cls} disabled={future} onClick={() => onPick(d)} aria-label={d} aria-pressed={d === value ? 'true' : 'false'}>
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <div class="small muted">Marked days have something recorded.</div>
    </div>
  );
}
