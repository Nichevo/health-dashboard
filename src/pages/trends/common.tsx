import type { ComponentChildren } from 'preact';
import type { Compare } from '../../calc/oura';
import { isoToSerial, serialToIso, type IsoDate } from '../../data/dates';
import { fmt, monthYear, shortDate, signed, tone } from '../../ui/format';

export const dayX = (d: IsoDate) => isoToSerial(d);
export const xDate = (x: number) => shortDate(serialToIso(x));
export const xMonth = (x: number) => monthYear(serialToIso(x));

export function Card({ title, children, note, right }: { title: string; children: ComponentChildren; note?: ComponentChildren; right?: ComponentChildren }) {
  return (
    <div class="card">
      <div class="card-title"><h2>{title}</h2>{right}</div>
      {children}
      {note && <div class="small muted" style={{ marginTop: '8px' }}>{note}</div>}
    </div>
  );
}

export interface CompareRow {
  label: string;
  c: Compare;
  dp: number;
  unit?: string;
  higherIsBetter: boolean;
}

/** "Now / vs 7 before / vs baseline" table; green is better whichever way that is. */
export function CompareTable({ title, rows, hasBaseline }: { title: string; rows: CompareRow[]; hasBaseline: boolean }) {
  // Rounded first, so a change that shows as ±0 isn't coloured.
  const diff = (a: number | null, b: number | null, dp = 0) => (a != null && b != null ? Math.round((a - b) * 10 ** dp) / 10 ** dp : null);
  return (
    <div class="table-wrap">
      <table class="data">
        <thead>
          <tr><th>{title}</th><th class="num">Now</th><th class="num">vs prev 7</th>{hasBaseline && <th class="num">vs base</th>}</tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = diff(r.c.now, r.c.prev, r.dp);
            const b = diff(r.c.now, r.c.base, r.dp);
            return (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td class="num"><b>{fmt(r.c.now, r.dp, r.unit)}</b></td>
                <td class={`num ${tone(p, !r.higherIsBetter)}`}>{signed(p, r.dp)}</td>
                {hasBaseline && <td class={`num ${tone(b, !r.higherIsBetter)}`}>{signed(b, r.dp)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Meter({ label, source, value, target, unit, done }: { label: string; source: string; value: number | null; target: number; unit: string; done?: boolean }) {
  const pct = value == null || target <= 0 ? 0 : Math.min(100, (value / target) * 100);
  const hit = done ?? (value != null && value >= target);
  return (
    <div class="meter">
      <div class="between small">
        <span>{label} <span class="muted">· {source}</span></span>
        <b class={hit ? 'good' : ''}>{fmt(value, 0)} / {fmt(target, unit === 'min' && target % 1 ? 1 : 0)} {unit}{hit ? ' ✓' : ''}</b>
      </div>
      <div class="track"><div class={`fill${hit ? ' done' : ''}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export const NoOura = () => (
  <div class="card muted">No Oura data found. The app reads the "Oura Daily" and "Oura Workouts" tabs; if yours are named differently, add <code>tab.oura_daily</code> or <code>tab.oura_workouts</code> rows to the Settings tab.</div>
);
