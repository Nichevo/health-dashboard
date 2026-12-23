import type { Overview } from '../data/database';
import { keptUp, type KeptUp } from '../calc/status';
import { formatShort, formatWithDay } from '../data/dates';
import { rowsOf, shown } from './DatabaseBackups';

// Settings › Your own database: whether it keeps up with the sheet, and what it
// missed when it didn't.

/** Days without a miss before the database could take the lead. */
const PROVEN_DAYS = 14;

/** How it stands, in one line. */
function standing(k: KeptUp | null, waiting: string[] | undefined) {
  if (k?.missed != null) {
    if (!k.days) return `Last compared ${formatShort(k.last)}.`;
    return <b>Nothing missed since {formatShort(k.since!)}. That's {k.days >= PROVEN_DAYS ? `${k.days} days.` : `${k.days} of the ${PROVEN_DAYS} days it needs to prove itself.`}</b>;
  }
  if (!waiting) return null;
  if (waiting.length) return `The first copy isn't finished: ${waiting.length === 1 ? '1 tab is' : `${waiting.length} tabs are`} still to come. It carries on by itself, or press Copy and check.`;
  if (!k) return 'Not compared yet. That happens by itself, the next time you open the dashboard.';
  return `Everything was copied on ${formatShort(k.last)}. From the next day on, this also shows whether anything was missed.`;
}

/** `waiting` are the tabs no copy has reached yet, once that is known. */
export function CheckCard({ state, waiting }: { state: Overview; waiting: string[] | undefined }) {
  const k = keptUp(state.checks);
  const line = standing(k, waiting);
  const missed = state.checks.filter((c) => c.missed).slice(0, 5);
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Keeping up with your sheet</h2>
        {!!k?.missed && <span class="status-pill warn">{rowsOf(k.missed)} differed</span>}
        {k?.missed === 0 && !waiting?.length && <span class="status-pill good">Match</span>}
      </div>
      {line && <div class="small">{line}</div>}
      <div class="small muted">What you enter in the app or type in the sheet is sent here as soon as the app sees it. Once a day, on the first device you open, everything is also compared cell by cell, and whatever is missing is copied.</div>
      {missed.map((c) => (
        <div key={c.day}>
          <b class="small">{formatWithDay(c.day)}: {rowsOf(c.missed!)} differed, put right</b>
          <ul class="small" style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
            {c.cells.slice(0, 8).map((x) => (
              <li key={`${x.tab} ${x.cell}`}>{x.tab}, {x.day ? formatWithDay(x.day) : `row ${x.cell.replace(/\D/g, '')}`}, {x.column || `column ${x.cell.replace(/\d/g, '')}`}: sheet {shown(x.sheet)}, database {shown(x.database)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
