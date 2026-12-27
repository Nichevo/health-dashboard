import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, TargetedKeyboardEvent } from 'preact';
import { addDays, formatShort, formatWithDay, formatWithYear, isoToSerial, type IsoDate } from '../data/dates';
import { TELLING } from '../calc/likely';
import { toNumber, type DailyColumn } from '../data/dailyNumbers';
import type { Model } from '../data/store';
import { CellInput } from './DataCell';
import { FlagNote } from './DataPanels';
import { inText, isGap, useDaily, type Daily } from './useDaily';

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

/** The likely number to put right first, because the others follow from it: muscle, or body fat without one. */
const firstToType = (d: Daily, day: IsoDate, kg?: number | null) => {
  const [c] = TELLING.flatMap((k) => d.typed.find((x) => x.key === k) ?? []);
  return c && d.likely(day, kg).has(c.key) ? c : undefined;
};

/** Says that the grey numbers aren't saved yet, and saves them once they match the scale. */
export function LikelyBar({ d, day, kg, onSaved }: { d: Daily; day: IsoDate; kg?: number | null; onSaved?: () => void }) {
  const n = d.likely(day, kg).size;
  if (!n) return null;
  const first = firstToType(d, day, kg);
  return (
    <div class="likely-bar" role="status">
      <span class="grow"><b>{n === 1 ? 'The grey number is' : 'Grey numbers are'} likely, not saved yet.</b> {first ? `Put ${inText(first)} right first: the rest follow from it.` : 'Correct what differs from your scale.'}</span>
      <button type="button" class="btn small-btn primary" onClick={() => { d.saveLikely(day, kg); onSaved?.(); }}>{n === 1 ? 'Save it' : `Save these ${n}`}</button>
    </div>
  );
}

/** On Today, next to the weight: the rest of what the scale shows. */
export function RestOfScale({ model, day, kg, onSaved }: { model: Model; day: IsoDate; kg: number | null; onSaved: () => void }) {
  const d = useDaily(model);
  const box = useRef<HTMLDivElement>(null);
  // The weight is done, so the next thing to type is ready.
  useEffect(() => {
    const first = firstToType(d, day, kg);
    if (first) box.current?.querySelector<HTMLInputElement>(`[data-key="${first.key}"] input`)?.focus();
  }, []);
  return (
    <div class="stack" style={{ gap: '10px' }} ref={box} onKeyDown={(e) => enterMovesOn(e, box.current!, d, day)}>
      <div class="form-grid daily-form rest">{d.typed.filter((c) => c.key !== 'weight').map((c) => <Box key={c.key} d={d} c={c} day={day} kg={kg} />)}</div>
      {kg == null && <div class="small muted">Enter your weight first, and the likely numbers show here.</div>}
      <LikelyBar d={d} day={day} kg={kg} onSaved={onSaved} />
    </div>
  );
}

/** Enter goes to the next box. From the weight that's the one the others follow from, when they can be guessed. */
function enterMovesOn(e: TargetedKeyboardEvent<HTMLDivElement>, box: HTMLElement, d: Daily, day: IsoDate) {
  if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
  const all = [...box.querySelectorAll<HTMLInputElement>('.daily-form input')];
  if (!all.includes(e.target)) return;
  e.preventDefault();
  const keyOf = (el: Element) => el.closest<HTMLElement>('[data-key]')?.dataset.key;
  const kg = keyOf(e.target) === 'weight' ? toNumber(e.target.value) : NaN;
  const first = Number.isNaN(kg) ? undefined : firstToType(d, day, kg);
  const next = all.find((el) => first && keyOf(el) === first.key) ?? all[all.indexOf(e.target) + 1];
  if (next) next.focus();
  else e.target.blur();
}

function Box({ d, c, day, kg }: { d: Daily; c: DailyColumn; day: IsoDate; kg?: number | null }) {
  const [bad, setBad] = useState<string>();
  const last = c.scale ? d.lastBefore(day, c) : undefined;
  const text = d.text(day, c);
  const likely = d.likely(day, kg).get(c.key);
  const cls = ['field', 'daily-field', likely && 'likely', likely && c.key === firstToType(d, day, kg)?.key && 'first', d.flag(day)?.cells.includes(c.key) && 'odd', c.key === 'comments' && 'long'].filter(Boolean).join(' ');
  const when = last && (isoToSerial(day) - isoToSerial(last.day) < 7 ? formatWithDay(last.day).split(' ')[0] : formatShort(last.day));
  if (c.auto) return <div class={cls}><span>{c.label}</span><output>{text}</output><small>Worked out</small></div>;
  if (c.kind === 'tick') {
    return <div class={cls}><span>{c.label}</span><button class="chip" aria-pressed={text ? 'true' : 'false'} aria-label={c.label} onClick={() => d.type(day, c, text ? '' : 'x')}>{text ? '✓ Done' : 'Not done'}</button></div>;
  }
  return (
    <label class={cls} data-key={c.key}>
      <span>{c.label}{c.unit && c.unit.length < 3 && <i> {c.unit}</i>}</span>
      <CellInput text={text} number={c.kind !== 'text'} likely={likely} label={`${c.label}, ${formatWithYear(day)}`} save={(t) => d.save(day, c, t)} onBad={setBad} />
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
  const field = (c: DailyColumn) => <Box key={c.key} d={d} c={c} day={day} />;
  const past = day < d.today;
  return (
    <div class="card stack" ref={box} onKeyDown={(e) => enterMovesOn(e, box.current!, d, day)}>
      <div class="between"><b>{formatWithYear(day)}</b>{day === d.today ? <span class="small muted">Today</span> : d.missed(day) && <span class="status-pill warn">Missed</span>}</div>
      {odd && <FlagNote d={d} day={day} />}
      <div class="form-grid three daily-form">
        {d.scale.map(field)}
        <LikelyBar d={d} day={day} />
        {d.cols.filter((c) => !c.scale).map(field)}
      </div>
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
