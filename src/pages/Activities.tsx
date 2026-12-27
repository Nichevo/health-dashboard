import { useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { partsOf, samePart, togglePart, usualParts } from '../calc/phrases';
import { HABITS, isBlank, pickedColumns, refOf, sayPicked, type DailyColumn, type DailyKind } from '../data/dailyNumbers';
import { formatWithYear, type IsoDate } from '../data/dates';
import { findColumn, parseColumnRef } from '../data/headers';
import type { Model } from '../data/store';
import { TRACKING_TAB } from '../data/tracking';
import { CellInput } from './DataCell';
import { useDaily, type Daily } from './useDaily';

// The day's activity: habits to tick off, chores and the like in your own
// words, and comments. Each is a column of the "Other Habits" group in
// Tracking (or one you picked yourself), so a new one can be added any time.

/** Days of an activity looked at for what you usually write. */
const LOOK_BACK = 365;

/** A box for words, with what you've written before as buttons. */
function Words({ d, c, day }: { d: Daily; c: DailyColumn; day: IsoDate }) {
  const box = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState<string>();
  const text = d.text(day, c);
  const usual = useMemo(() => (c.key === 'comments' ? [] : usualParts(d.before(day, c, LOOK_BACK))), [d.days, c.key, day]);
  const has = partsOf(text);
  const tap = (part: string) => {
    // From the box itself: something you just typed may not be back in `text` yet.
    const now = box.current?.querySelector('textarea')?.value ?? text;
    d.type(day, c, togglePart(now, part));
  };
  return (
    <div class="act-words" ref={box}>
      <label class="field"><span>{c.label}</span>
        <CellInput area text={text} label={`${c.label}, ${formatWithYear(day)}`} save={(t) => d.save(day, c, t)} onBad={setBad} />
      </label>
      {bad && <small class="bad">{bad}</small>}
      {usual.length > 0 && (
        <div class="chips" role="group" aria-label={`${c.label}, what you've written before`}>
          {usual.map((p) => { const on = has.some((x) => samePart(x, p)); return <button key={p} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => tap(p)}>{p}</button>; })}
        </div>
      )}
    </div>
  );
}

const Count = ({ d, c, day }: { d: Daily; c: DailyColumn; day: IsoDate }) => {
  const [bad, setBad] = useState<string>();
  return (
    <label class="field daily-field"><span>{c.label}</span>
      <CellInput number text={d.text(day, c)} label={`${c.label}, ${formatWithYear(day)}`} save={(t) => d.save(day, c, t)} onBad={setBad} />
      {bad && <small class="bad">{bad}</small>}
    </label>
  );
};

const KINDS: [DailyKind, string, string][] = [['tick', 'Done or not', 'One tap a day, like guitar'], ['text', 'What I did', 'In your own words, like gardening'], ['number', 'A number', 'Such as minutes or pages']];

/** Something new to keep track of from now on. */
export function AddActivity({ model, d, close }: { model: Model; d: Daily; close: () => void }) {
  const { addField, saveSettings, toast } = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<DailyKind>('tick');
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState('');
  const { map, snapshot, settings } = model;
  const picks = pickedColumns(settings.raw.daily_columns);
  // These have a meaning where the app keeps the names of columns.
  const clean = name.replace(/[;:›>]/g, ' ').replace(/\s+/g, ' ').trim();
  const fail = (e: unknown) => { setWhy(e instanceof TypeError ? 'This needs a connection.' : e instanceof Error ? e.message : String(e)); setBusy(false); };
  const add = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    if (!clean) { setWhy('Give it a name.'); return; }
    setWhy('');
    const own = { name: clean, group: HABITS };
    const there = findColumn(map, { header: clean, group: HABITS }).column;
    if (there && d.activities.some((c) => c.column.index === there.index)) { setWhy(`${there.name} is on the list already.`); return; }
    setBusy(true);
    const setting = { daily_columns: sayPicked([...picks, { ref: refOf(own), kind }]) };
    try {
      // One you stopped using is still in the sheet: it comes back with everything in it.
      if (there) await saveSettings(setting);
      else {
        const index = Math.max(map.columns.length, snapshot.tracking.reduce((n, r) => Math.max(n, r?.length ?? 0), 0));
        await addField(TRACKING_TAB, { index, head: map.headerRowCount, name: clean, ...(map.headerRowCount > 1 ? { band: HABITS } : {}) }, map.headerRowCount > 1 ? setting : { daily_columns: sayPicked([...picks, { ref: clean, kind }]) });
      }
      toast(`${clean} is on your list now`);
      close();
    } catch (err) { fail(err); }
  };
  // Only ones you put there and never used: the others go by themselves half a year after you last used them.
  const off = d.activities.filter((c) => c.picked);
  const takeOff = (c: DailyColumn) => saveSettings({ daily_columns: sayPicked(picks.filter((x) => findColumn(map, parseColumnRef(x.ref)).column?.index !== c.column.index)) })
    .then(() => toast(`${c.label} is off the list. What's in the sheet stays.`)).catch(fail);
  return (
    <form class="act-add stack" onSubmit={add}>
      <label class="field"><span>What do you want to keep track of?</span>
        <input type="text" value={name} maxLength={40} autocomplete="off" placeholder="Reading" ref={(el) => { if (el && !name && matchMedia('(pointer: fine)').matches) el.focus(); }} onInput={(e) => { setName(e.currentTarget.value); setWhy(''); }} />
      </label>
      <div class="chips" role="group" aria-label="How you enter it">{KINDS.map(([k, label]) => <button key={k} type="button" class="chip" aria-pressed={kind === k ? 'true' : 'false'} onClick={() => setKind(k)}>{label}</button>)}</div>
      <div class="small muted">{KINDS.find(([k]) => k === kind)![2]}. It gets a column of its own at the far right of Tracking.</div>
      {why && <div class="small bad" role="alert">{why}</div>}
      <div class="row wrap"><button type="submit" class="btn primary small-btn" disabled={busy}>{busy ? 'Adding…' : 'Add it'}</button><button type="button" class="btn small-btn" onClick={close}>Cancel</button></div>
      {off.length > 0 && <div class="small muted">Take off the list: {off.map((c) => <button key={c.key} type="button" class="link" onClick={() => void takeOff(c)}>{c.label} ×</button>)}</div>}
    </form>
  );
}

/** The section on the Data page: everything open, ready to type in. */
export function ActivitySection({ d, model, day }: { d: Daily; model: Model; day: IsoDate }) {
  const [adding, setAdding] = useState(false);
  const of = (k: DailyKind[]) => d.activities.filter((c) => k.includes(c.kind));
  return (
    <div class="card stack">
      <div class="between"><b>Day's activity</b><button type="button" class="btn small-btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>+ Add an activity</button></div>
      {adding && <AddActivity model={model} d={d} close={() => setAdding(false)} />}
      {of(['tick']).length > 0 && (
        <div class="chips act-ticks">
          {of(['tick']).map((c) => { const on = !!d.text(day, c); return <button key={c.key} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => d.type(day, c, on ? '' : 'x')}>{on ? '✓ ' : ''}{c.label}</button>; })}
        </div>
      )}
      {of(['number', 'percent']).length > 0 && <div class="form-grid three daily-form">{of(['number', 'percent']).map((c) => <Count key={c.key} d={d} c={c} day={day} />)}</div>}
      {of(['text']).map((c) => <Words key={`${c.key}${day}`} d={d} c={c} day={day} />)}
    </div>
  );
}

/** The row on Today's list. Nothing here counts as missing: not every day has a bit of everything. */
export function ActivityRow({ model, day }: { model: Model; day: IsoDate }) {
  const d = useDaily(model);
  const [open, setOpen] = useState<string>();
  const now = d.activities.find((c) => c.key === open);
  const done = d.activities.filter((c) => !isBlank(d.raw(day, c))).length;
  const tap = (c: DailyColumn) => {
    if (c.kind === 'tick') d.type(day, c, d.text(day, c) ? '' : 'x');
    else setOpen(open === c.key ? undefined : c.key);
  };
  return (
    <div class="act-row">
      <div class="between"><span><span class="todo-label">Day's activity</span>{done > 0 && <span class="small muted"> {done} entered</span>}</span><a class="small" href={`#/data/${day}`} style={{ fontWeight: 600 }}>All ›</a></div>
      <div class="todo-pills">
        {d.activities.map((c) => {
          const text = d.text(day, c);
          const tick = c.kind === 'tick';
          return (
            <button key={c.key} type="button" class={`todo-pill${text ? ' on' : ''}${open === c.key ? ' open' : ''}`} aria-pressed={tick ? !!text : undefined} aria-expanded={tick ? undefined : open === c.key} aria-label={tick ? c.label : text ? `${c.label}: ${text}, change` : `Enter ${c.label}`} onClick={() => tap(c)}>
              {c.label} {text ? <strong>{tick ? '✓' : text}</strong> : <span class="plus" aria-hidden="true">+</span>}
            </button>
          );
        })}
        <button type="button" class={`todo-pill new${open === 'new' ? ' open' : ''}`} aria-expanded={open === 'new'} onClick={() => setOpen(open === 'new' ? undefined : 'new')}>+ Add an activity</button>
      </div>
      {(now || open === 'new') && (
        <div class="todo-open stack" style={{ gap: '8px' }}>
          {now ? now.kind === 'text' ? <Words key={now.key} d={d} c={now} day={day} /> : <Count key={now.key} d={d} c={now} day={day} /> : <AddActivity model={model} d={d} close={() => setOpen(undefined)} />}
          {now && <div class="between small"><span /><button type="button" class="btn small-btn soft" onClick={() => setOpen(undefined)}>Done</button></div>}
        </div>
      )}
    </div>
  );
}
