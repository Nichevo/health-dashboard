import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, TargetedKeyboardEvent } from 'preact';
import { addDays, formatShort, formatWithDay, formatWithYear, isoToSerial, type IsoDate } from '../data/dates';
import type { DailyColumn } from '../data/dailyNumbers';
import { CellInput } from './DataCell';
import { FlagNote } from './DataPanels';
import { isGap, type Daily } from './useDaily';

// One day at a time, for the phone: the days in a strip, a box per number with
// the last one before it underneath, and a way out when it was the wrong day.

/** Days in the strip. */
const STRIP = 60;

function DayStrip({ d, day, go }: { d: Daily; day: IsoDate; go: (day: IsoDate) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const recent = d.days.filter((x): x is IsoDate => !isGap(x)).slice(0, STRIP);
  const days = recent.includes(day) ? recent : [day, ...Array.from({ length: 6 }, (_, i) => addDays(day, -i - 1))];
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-current]');
    if (el) box.current!.scrollTo({ left: el.offsetLeft - box.current!.clientWidth / 2 + el.offsetWidth / 2 });
  }, [day]);
  return (
    <div class="data-days" ref={box}>
      {[...days].reverse().map((x) => {
        const mark = d.flag(x) ? 'odd' : d.missed(x) ? 'bare' : undefined;
        const [name, no] = formatWithDay(x).split(' ');
        return <button key={x} aria-current={x === day ? 'date' : undefined} aria-label={`${formatWithYear(x)}${mark === 'odd' ? ', looks mixed up' : mark ? ', missed' : ''}`} onClick={() => go(x)}><span>{name}</span><b>{no}</b>{mark && <i class={mark} />}</button>;
      })}
    </div>
  );
}

function Box({ d, c, day }: { d: Daily; c: DailyColumn; day: IsoDate }) {
  const [bad, setBad] = useState<string>();
  const last = c.scale ? d.lastBefore(day, c) : undefined;
  const text = d.text(day, c);
  const cls = ['field', 'daily-field', d.flag(day)?.cells.includes(c.key) && 'odd', c.key === 'comments' && 'long'].filter(Boolean).join(' ');
  const when = last && (isoToSerial(day) - isoToSerial(last.day) < 7 ? formatWithDay(last.day).split(' ')[0] : formatShort(last.day));
  if (c.auto) return <div class={cls}><span>{c.label}</span><output>{text}</output><small>Worked out</small></div>;
  if (c.kind === 'tick') {
    return <div class={cls}><span>{c.label}</span><button class="chip" aria-pressed={text ? 'true' : 'false'} aria-label={c.label} onClick={() => d.type(day, c, text ? '' : 'x')}>{text ? '✓ Done' : 'Not done'}</button></div>;
  }
  return (
    <label class={cls}>
      <span>{c.label}{c.unit && c.unit.length < 3 && <i> {c.unit}</i>}</span>
      <CellInput text={text} number={c.kind !== 'text'} label={`${c.label}, ${formatWithYear(day)}`} save={(t) => d.save(day, c, t)} onBad={setBad} />
      {bad ? <small class="bad">{bad}</small> : last ? <small>{when} {last.text}</small> : null}
    </label>
  );
}

interface DayProps { d: Daily; day: IsoDate; go: (day: IsoDate) => void; open: (what: 'move' | 'swap' | 'changes') => void; /** What was opened, under the buttons that open it. */ children?: ComponentChildren }

export function DataDay(p: DayProps) {
  // A new day starts with fresh boxes: nothing half typed goes along.
  return <><DayStrip d={p.d} day={p.day} go={p.go} /><DayForm key={p.day} {...p} /></>;
}

function DayForm({ d, day, go, open, children }: DayProps) {
  const box = useRef<HTMLDivElement>(null);
  // What was wrong before you came is said at the top. What comes up while you type is said below, so the boxes stay where they are.
  const odd = useRef(!!d.flag(day)).current;
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    const all = [...box.current!.querySelectorAll<HTMLInputElement>('.daily-form input')];
    if (!all.includes(e.target)) return;
    e.preventDefault();
    const next = all[all.indexOf(e.target) + 1];
    if (next) next.focus();
    else e.target.blur();
  };
  const past = day < d.today;
  return (
    <div class="card stack" ref={box} onKeyDown={onKeyDown}>
      <div class="between"><b>{formatWithYear(day)}</b>{day === d.today ? <span class="small muted">Today</span> : d.missed(day) && <span class="status-pill warn">Missed</span>}</div>
      {odd && <FlagNote d={d} day={day} />}
      <div class="form-grid three daily-form">{d.cols.map((c) => <Box key={c.key} d={d} c={c} day={day} />)}</div>
      {!odd && <FlagNote d={d} day={day} />}
      <div class="row daily-next">
        <button class="btn" disabled={d.empty(day)} onClick={() => open('move')}>Wrong day? Move</button>
        {past ? <button class="btn primary" onClick={() => go(addDays(day, 1))}>Next day ›</button> : <button class="btn primary" onClick={() => go(addDays(day, -1))}>‹ Day before</button>}
      </div>
      <div class="row daily-more">
        <button class="link" onClick={() => open('swap')}>Swap with another day</button>
        <button class="link" disabled={d.empty(day)} onClick={() => d.clear(d.scale.map((c) => ({ day, c })))}>Clear these numbers</button>
        <button class="link" onClick={() => open('changes')}>See changes</button>
      </div>
      {children}
    </div>
  );
}
