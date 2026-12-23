import type { Cell, Overview } from '../data/database';
import { keptUp, type KeptUp } from '../calc/status';
import { formatShort, formatWithDay } from '../data/dates';
import { num, rowsOf, shown } from './DatabaseBackups';
import type { SumsCheck } from '../../server/database';

// Settings › Your own database: whether it keeps up with the sheet, and what it
// missed when it didn't. Also whether the app can work out what the sheet's
// formulas do.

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

const cellsOf = (n: number) => `${num(n)} ${n === 1 ? 'cell' : 'cells'}`;
const brief = (c: Cell) => shown(typeof c === 'number' ? Number(c.toFixed(3)) : c);

/** What the app gets for the columns with formulas, against what the sheet gets. */
export function SumsCard({ sums: s }: { sums: SumsCheck }) {
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>What your sheet works out</h2>
        {s.other ? <span class="status-pill warn">{cellsOf(s.other)} differ{s.other === 1 && 's'}</span> : <span class="status-pill good">Same</span>}
      </div>
      <div class="small">
        <b>{s.other ? `The app gets something else in ${cellsOf(s.other)}.` : `The app gets the same answers${s.since && s.since !== s.day ? `, every day since ${formatShort(s.since)}` : ''}.`}</b>
        {' '}Compared on {formatShort(s.day)}: {cellsOf(s.cells)}.
        {!!s.other && ' Your sheet\'s answers are the ones used, so nothing goes wrong. It has to be put right before the database can take over.'}
      </div>
      {!!s.other && (
        <ul class="small" style={{ margin: 0, paddingLeft: '18px' }}>
          {s.examples.map((x) => <li key={`${x.tab} ${x.cell}`}>{x.tab}, {x.day ? formatWithDay(x.day) : `cell ${x.cell}`}, {x.column}: sheet {brief(x.sheet)}, app {brief(x.app)}</li>)}
        </ul>
      )}
      <div class="small muted">Columns such as Chg, Kg FCST, Fast hours and the food scores come from formulas in your sheet. They have to carry on without it, so the app works them out too, and holds its answers against the sheet's once a day.</div>
      {s.own > 0 && <div class="small muted">{cellsOf(s.own)} {s.own === 1 ? 'holds' : 'hold'} something you put there by hand instead. {s.own === 1 ? 'That stays as it is.' : 'Those stay as they are.'}</div>}
    </div>
  );
}
