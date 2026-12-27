import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Change, CellEdit } from '../data/cells';
import { isBlank, readTyped, valueOf, type DailyColumn, type Raw } from '../data/dailyNumbers';
import { addDays, formatWithDay, formatWithYear, isIsoDate, type IsoDate } from '../data/dates';
import { pastedDate } from '../data/pasted';
import type { Pasted } from './DataGrid';
import { inText, isGap, type Daily, type Put } from './useDaily';

// What the Data page opens above the numbers: moving or swapping days, looking
// back at changes, and checking a pasted block before it's saved.

export function Panel({ name, children }: { name: string; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current!.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), []);
  return <div class="data-panel" role="group" aria-label={name} ref={box}>{children}</div>;
}

/** Which day to move to, or swap with. */
export function MovePanel({ d, kind, day, close }: { d: Daily; kind: 'move' | 'swap'; day: IsoDate; close: (to?: IsoDate) => void }) {
  // Missed days within a week, the nearest first.
  const missed = useMemo(() => [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7].map((n) => addDays(day, n)).filter((x) => x <= d.today && d.missed(x)), [day]);
  const near = [addDays(day, -1), addDays(day, 1)].filter((x) => x <= d.today);
  const [to, setTo] = useState<IsoDate>(() => (kind === 'move' && missed[0]) || near[0]);
  const [habits, setHabits] = useState(false);
  const full = !d.empty(to);
  const chips = [...new Set([...near, ...(kind === 'move' ? missed.slice(0, 3) : [])])].sort();
  const done = (ok: boolean) => close(ok ? to : undefined);
  return (
    <Panel name={kind === 'move' ? `Move ${formatWithYear(day)}` : `Swap ${formatWithYear(day)}`}>
      <b>{kind === 'move' ? `Move the numbers of ${formatWithYear(day)} to` : `Swap ${formatWithYear(day)} with`}</b>
      <div class="chips">
        {chips.map((x) => <button key={x} class="chip" aria-pressed={to === x ? 'true' : 'false'} onClick={() => setTo(x)}>{formatWithYear(x)}{d.empty(x) ? ' · empty' : ''}</button>)}
        <input type="date" aria-label="Another day" value={to} max={d.today} onChange={(e) => { const v = e.currentTarget.value; if (isIsoDate(v) && v <= d.today && v !== day) setTo(v); }} />
      </div>
      <div class="small muted">{formatWithYear(day)}: {d.inLine(day) || 'nothing'}<br />{formatWithYear(to)}: {d.inLine(to) || 'nothing yet'}</div>
      {d.cols.some((c) => !c.scale) && <label class="row small"><input type="checkbox" checked={habits} onChange={(e) => setHabits(e.currentTarget.checked)} /> The day's activity and comments too</label>}
      <div class="row wrap">
        {kind === 'swap' || full
          ? <button class="btn primary small-btn" onClick={() => done(d.swap(day, to, habits))}>Swap the two days</button>
          : <button class="btn primary small-btn" onClick={() => done(d.move(day, to, habits))}>Move to {formatWithYear(to)}</button>}
        {kind === 'move' && full && <button class="btn small-btn" onClick={() => done(d.move(day, to, habits))}>Move and replace {formatWithYear(to)}</button>}
        <button class="btn small-btn" onClick={() => close()}>Cancel</button>
      </div>
    </Panel>
  );
}

/** The changes of one table, as the Data page keeps them. */
export interface ChangeLog {
  changes: Change[];
  newest?: Change;
  undone: (c: Change) => boolean;
  undo: (c: Change) => void;
  say: (e: CellEdit, v: Raw) => string;
}

/** What a change did, in a line. */
function detail(log: ChangeLog, c: Change): string {
  if (c.whole) {
    const rows = c.rows!.slice(0, 2).map((r) => r.was.flatMap((v, i) => (isBlank(v) ? [] : [log.say({ as: c.table!.as[i] } as CellEdit, v)])).slice(0, 5).join(', '));
    return `${rows.join('; ')}${c.rows!.length > 2 ? ` and ${c.rows!.length - 2} more rows` : ''}`;
  }
  // What was moved is told once, as what it is, not as leaving one day and landing on another.
  const cells = c.cells.filter((e) => !e.quiet && !(c.kind === 'moved' && isBlank(e.after)));
  const one = (e: CellEdit) => (c.kind === 'moved'
    ? `${e.label} ${log.say(e, e.after)}`
    : `${e.day && cells.some((x) => x.day !== e.day) ? `${formatWithDay(e.day)} ` : ''}${e.label} ${log.say(e, e.before)} → ${log.say(e, e.after)}`);
  return `${cells.slice(0, 4).map(one).join('; ')}${cells.length > 4 ? ` and ${cells.length - 4} more` : ''}`;
}

/** Changes made on this device, newest first: all of them, or only those `about` something. */
export function ChangesPanel({ log, about, close }: { log: ChangeLog; about?: { name: string; has: (c: Change) => boolean }; close: () => void }) {
  const [more, setMore] = useState(false);
  const list = [...log.changes].reverse().filter((c) => !about || about.has(c));
  const time = (c: Change) => new Date(c.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <Panel name="Changes">
      <div class="between"><b>{about ? `Changes to ${about.name}` : 'Changes'}</b><button class="btn small-btn" onClick={close}>Close</button></div>
      {!list.length && <div class="small muted">None made on this device.</div>}
      {list.slice(0, more ? undefined : 8).map((c) => {
        const undone = log.undone(c);
        return (
          <div key={c.id} class="data-change">
            <div class="grow">
              <div>{c.kind === 'undone' ? 'Put back: ' : ''}{c.what}{undone && <span class="muted"> · undone</span>}{c.state === 'refused' && <span class="bad"> · not saved</span>}{c.state === 'waiting' && <span class="muted"> · waiting to be sent</span>}</div>
              <div class="small muted">{time(c)} · {detail(log, c)}</div>
              {c.note && <div class="small muted">{c.note}</div>}
            </div>
            {c.state !== 'refused' && !undone && c.kind !== 'undone' && <button class="btn small-btn" onClick={() => log.undo(c)}>Undo</button>}
          </div>
        );
      })}
      {list.length > 8 && !more && <button class="link" onClick={() => setMore(true)}>Show all {list.length}</button>}
      <div class="small muted">Made on this device. Changes you make on another device are listed there.</div>
    </Panel>
  );
}

/** The last change, with a way back. Also says when one couldn't be saved. */
export function ChangeBar({ log, since }: { log: ChangeLog; since: number }) {
  const c = log.newest;
  if (!c || c.at < since) return null;
  if (c.state === 'refused') return <div class="change-bar warn" role="alert"><span>Not done: {c.what}. {c.note}</span></div>;
  return (
    <div class="change-bar" role="status">
      <span>{c.kind === 'undone' ? 'Put back: ' : ''}{c.what}{c.note ? `. ${c.note}` : ''}<span class="muted small"> · {c.state === 'saved' ? 'saved' : navigator.onLine ? 'saving…' : 'kept on this device'}</span></span>
      <button class="link-btn" onClick={() => log.undo(c)}>{c.kind === 'undone' ? 'Redo' : 'Undo'}</button>
    </div>
  );
}

/** What looks wrong about a day, with a way to put it right. */
export function FlagNote({ d, day }: { d: Daily; day: IsoDate }) {
  const f = d.flag(day);
  if (!f) return null;
  return (
    <div class="flag-note">
      <span class="grow"><b>{formatWithYear(day)}:</b> {f.say}</span>
      {f.fix && <button class="btn small-btn primary" onClick={() => d.fix(day, f)}>{f.fix.label}</button>}
      <button class="btn small-btn" onClick={() => d.itsRight(day)}>It's right</button>
    </div>
  );
}

export const Choice = ({ say, a, b, first, pick }: { say: string; a: string; b: string; first: boolean; pick: (first: boolean) => void }) => (
  <div class="row wrap small"><span class="muted" style={{ minWidth: '56px' }}>{say}</span><div class="seg"><button aria-pressed={first ? 'true' : 'false'} onClick={() => pick(true)}>{a}</button><button aria-pressed={first ? 'false' : 'true'} onClick={() => pick(false)}>{b}</button></div></div>
);

/** A block pasted from another place: which day and heading each value goes to, before it's saved. */
export function PastePanel({ d, pasted, close }: { d: Daily; pasted: Pasted; close: () => void }) {
  const { block, day, c } = pasted;
  // A first column of dates says where each row goes.
  const dates = useMemo(() => block.map((line) => pastedDate(line[0] ?? '', d.today)), [block]);
  const dated = block[0].length > 1 && dates.every((x) => x);
  const lines = dated ? block.map((l) => l.slice(1)) : block;
  const wide = Math.max(...lines.map((l) => l.length));
  // Sheets run from older to newer days and have the columns in their own order; this page runs the other way.
  const [up, setUp] = useState(true);
  const onDay = (i: number): IsoDate => (dated ? dates[i]! : addDays(day, up ? i : -i));
  const orders = useMemo(() => {
    const page = Array.from({ length: wide }, (_, j) => d.cols[d.cols.indexOf(c) + j]);
    const sheet = Array.from({ length: wide }, (_, j) => d.cols.find((x) => x.column.index === c.column.index + j));
    return { page, sheet };
  }, [block]);
  /** How many of the values look at home under the headings an order gives them. */
  const score = (order: (DailyColumn | undefined)[]) => lines.reduce((sum, line) => sum + line.reduce((n, t, j) => {
    const col = order[j];
    const got = col && readTyped(col, t);
    if (!got?.ok || !col!.def || got.raw == null) return n;
    const usual = d.usual(col!.key, day);
    return n + (usual == null || Math.abs(valueOf(col!, got.raw)! - usual) <= col!.def.far * 3 ? 1 : 0);
  }, 0), 0);
  const same = orders.page.every((x, j) => x === orders.sheet[j]);
  const [order, setOrder] = useState<'page' | 'sheet'>(() => (score(orders.page) > score(orders.sheet) ? 'page' : 'sheet'));
  const cols = orders[order];

  const cells: Put[] = [];
  const bad: string[] = [];
  let late = 0;
  lines.forEach((line, i) => {
    const on = onDay(i);
    if (on > d.today) { late++; return; }
    line.forEach((t, j) => {
      const col = cols[j];
      if (!col || col.auto || t.trim() === '') return;
      const got = d.read(on, col, t);
      if (got.ok) cells.push({ day: on, c: col, raw: got.raw });
      else bad.push(`${formatWithDay(on)}: ${got.why}`);
    });
  });
  const used = cols.map((col, j) => ({ col, j })).filter((x): x is { col: DailyColumn; j: number } => !!x.col && !x.col.auto);
  const days = new Set(cells.map((x) => x.day)).size;
  return (
    <Panel name="Paste">
      <b>Paste: is this right?</b>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Day</th>{used.map(({ col, j }) => <th key={j} class="num">{col.label}</th>)}</tr></thead>
          <tbody>{lines.slice(0, 12).map((line, i) => <tr key={i} class={onDay(i) > d.today ? 'muted' : undefined}><td>{formatWithYear(onDay(i))}</td>{used.map(({ j }) => <td key={j} class="num">{line[j]}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {lines.length > 12 && <div class="small muted">and {lines.length - 12} more rows</div>}
      {!dated && lines.length > 1 && <Choice say="Rows" a="Oldest day first" b="Newest day first" first={up} pick={setUp} />}
      {!same && <Choice say="Columns" a="As in the sheet" b="As on this page" first={order === 'sheet'} pick={(x) => setOrder(x ? 'sheet' : 'page')} />}
      {late > 0 && <div class="small muted">{late} {late === 1 ? 'row is' : 'rows are'} after today and won't be pasted.</div>}
      {bad.length > 0 && <div class="small bad">Left out: {bad.slice(0, 3).join(' ')}{bad.length > 3 && ` And ${bad.length - 3} more.`}</div>}
      <div class="row wrap">
        <button class="btn primary small-btn" disabled={!cells.length} onClick={() => { d.put('pasted', days === 1 ? `${formatWithDay(cells[0].day)}: ${cells.length === 1 ? inText(cells[0].c) : `${cells.length} values`} pasted` : `Pasted on ${days} days`, cells); close(); }}>Paste {cells.length} {cells.length === 1 ? 'value' : 'values'}</button>
        <button class="btn small-btn" onClick={close}>Cancel</button>
      </div>
    </Panel>
  );
}

/** Days to look at: missed, or marked as mixed up. */
export function ToLookAt({ d, go }: { d: Daily; go: (day: IsoDate, key?: string) => void }) {
  const [all, setAll] = useState(false);
  const list = d.days.filter((x): x is IsoDate => !isGap(x)).slice(0, 60).map((day) => ({ day, f: d.flag(day), missed: d.missed(day) })).filter((x) => x.f || x.missed);
  if (!list.length) return null;
  const words = { text: 'not a number', mixed: 'mixed up?', far: 'far off?', sum: "doesn't add up", same: 'typed twice?' };
  return (
    <div class="chips look-at">
      <span class="small muted">To look at:</span>
      {list.slice(0, all ? undefined : 5).map(({ day, f, missed }) => <button key={day} class={`chip ${f ? 'odd' : 'bare'}`} onClick={() => go(day, f?.cells[0])}>{formatWithDay(day)} · {missed ? 'missed' : words[f!.kind]}</button>)}
      {!all && list.length > 5 && <button class="link" onClick={() => setAll(true)}>and {list.length - 5} more</button>}
    </div>
  );
}
