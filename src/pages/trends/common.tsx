import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { addDays } from '../../data/dates';
import type { Compare } from '../../calc/oura';
import { isoToSerial, serialToIso, type IsoDate } from '../../data/dates';
import { fmt, monthYear, shortDate, signed, tone } from '../../ui/format';

export const dayX = (d: IsoDate) => isoToSerial(d);
export const xDate = (x: number) => shortDate(serialToIso(x));
export const xMonth = (x: number) => monthYear(serialToIso(x));

export const CHART_RANGES = [
  { id: '1M', days: 30 },
  { id: '3M', days: 91 },
  { id: '6M', days: 182 },
  { id: '1Y', days: 365 },
  { id: 'All', days: 0 },
];

/** A chart time range: the chosen id, its first date ('' for All), and whether it is short enough to show single days. */
export function useChartRange(initial = '6M') {
  const [id, setId] = useState(initial);
  const r = CHART_RANGES.find((x) => x.id === id) ?? CHART_RANGES[2];
  const from = (today: IsoDate) => (r.days ? addDays(today, -r.days) : '');
  return { id, setId, from, daily: r.days > 0 && r.days <= 31 };
}

export function RangePicker({ id, setId }: { id: string; setId: (id: string) => void }) {
  return (
    <div class="seg" role="group" aria-label="Range">
      {CHART_RANGES.map((r) => <button key={r.id} aria-pressed={id === r.id ? 'true' : 'false'} onClick={() => setId(r.id)}>{r.id}</button>)}
    </div>
  );
}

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

/** The one wording used under every chart with a "your normal" band. */
export function normalNote(per: 'night' | 'day' | 'week' | 'morning') {
  return per === 'week'
    ? 'Shaded: your usual range, the middle 80% of the 26 weeks before each week.'
    : `Shaded: your usual range, the middle 80% of the 60 days before each ${per}. Ringed ${per === 'night' ? 'nights' : per === 'morning' ? 'mornings' : 'days'} were outside it.`;
}
