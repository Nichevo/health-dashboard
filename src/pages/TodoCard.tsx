import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { tagsFrom, type Part } from '../data/checkins';
import { hasScale } from '../data/dailyNumbers';
import { withAnswers, type Answers } from '../calc/checkin';
import { BUILT_IN } from '../calc/exercises';
import { keyOf, type Slot, type TodayRow } from '../calc/supplements';
import { recentTakes, type RecentTake } from '../calc/suppRecent';
import { hhmm, type Usual } from '../calc/usual';
import { suppWarnings, todayList, type ListItem, type ListRow } from '../calc/todayList';
import { AllergyExtras, ItemRow, hmNow } from './CheckIn';
import { AmountSheet, ExtraDose, useTicks } from './Supplements';
import { DrinkForm, quickWater } from './DrinksCard';
import { EditTake } from './SuppRecent';

// "To do today": every value shows on the list itself, and whatever isn't
// entered yet is a dashed pill you tap to fill in right there. What to ask when
// is learned from your own entries (calc/todayList). Also used, narrower, in
// the side menu on wide screens, and for an earlier day (#/today/<date>), where
// every gap shows at once and a supplement asks what time it was.

const Tick = ({ on }: { on: boolean }) => (
  <span class={`todo-dot${on ? ' on' : ''}`} aria-hidden="true">
    {on && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
  </span>
);

const minutesNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One or more numbers with a Save button; the first is ready to type in. */
function NumberBox({ fields, onSave }: { fields: { label: string; value: number | null; whole?: boolean }[]; onSave: (v: (number | null)[]) => Promise<void> }) {
  const [text, setText] = useState(fields.map((f) => (f.value == null ? '' : String(f.value))));
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const nums = text.map((t) => (t.trim() === '' ? null : Number(t.trim().replace(',', '.'))));
  const bad = nums.some((n) => n != null && !(n >= 0));
  const same = nums.every((n, i) => n === fields[i].value);
  const save = async (e: Event) => {
    e.preventDefault();
    if (bad || same || busy) return;
    setBusy(true);
    try { await onSave(nums); } finally { setBusy(false); }
  };
  return (
    <form class="todo-nums" onSubmit={save}>
      {fields.map((f, i) => (
        <label key={f.label} class="field">{f.label}
          <input ref={i ? undefined : first} type="text" inputMode={f.whole ? 'numeric' : 'decimal'} value={text[i]} onInput={(e) => setText(text.map((t, j) => (j === i ? (e.target as HTMLInputElement).value : t)))} />
        </label>
      ))}
      <button class="btn primary" type="submit" disabled={busy || bad || same}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

function NoteBox({ note, onSave }: { note: string; onSave: (v: string) => Promise<void> }) {
  const [text, setText] = useState(note);
  return (
    <form class="todo-nums" onSubmit={(e) => { e.preventDefault(); void onSave(text.trim()); }}>
      <label class="field">Note<input type="text" value={text} placeholder="e.g. busy day, slept badly" onInput={(e) => setText((e.target as HTMLInputElement).value)} /></label>
      <button class="btn primary" type="submit" disabled={text.trim() === note}>Save</button>
    </form>
  );
}

/** What time a supplement was taken on an earlier day, starting from your usual. */
function TimeBox({ start, onSave }: { start: string; onSave: (time: string) => void }) {
  const [time, setTime] = useState(start);
  return (
    <form class="todo-nums" onSubmit={(e) => { e.preventDefault(); if (time) onSave(time); }}>
      <label class="field">About what time?<input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} /></label>
      <button class="btn primary" type="submit" disabled={!time}>Taken</button>
    </form>
  );
}

/** When there's no usual time to go by yet. */
const SLOT_TIME: Record<Slot, string> = { fasting: '08:00', am: '08:00', any: '12:00', lunch: '12:00', bed: '21:30' };
const usualTime = (u: Usual, slot: Slot) => (u.typical != null ? hhmm(u.typical) : SLOT_TIME[slot]);

// Numbers saved from any list on the page, by day and field, until a copy of
// the sheet read since then is in. Shared, so Today, the side menu and an
// earlier day all show them.
const held = new Map<string, { v: number | null; at: number }>();
const heldFor = (date: IsoDate, loadedAt: number): Record<string, number | null> =>
  Object.fromEntries([...held].filter(([k, h]) => k.startsWith(`${date}:`) && h.at > loadedAt).map(([k, h]) => [k.slice(date.length + 1), h.v]));

/** The list of a day that's over. */
export const pastList = (model: Model, date: IsoDate) => todayList(model, date, 24 * 60, heldFor(date, model.snapshot.loadedAt), true);

/** Saves one number or answer at a time, and keeps numbers on show until the fresh copy of the sheet is in. */
function useSaves(model: Model, today: IsoDate, past: boolean) {
  const { saveCheckIn, saveLog, addExLog, toast } = useApp();
  const [, redraw] = useState(0);
  const justSaved = heldFor(today, model.snapshot.loadedAt);
  const hold = (v: Record<string, number | null>) => {
    for (const [k, x] of Object.entries(v)) held.set(`${today}:${k}`, { v: x, at: Date.now() });
    redraw((n) => n + 1);
  };

  const answer = async (part: Part, a: Answers): Promise<boolean> => {
    try {
      await saveCheckIn(withAnswers(model.checkins.find((c) => c.date === today), today, part, a, past ? '' : hmNow()));
      return true;
    } catch (e) { toast(errorText(e)); return false; }
  };

  const numbers = async (v: Record<string, number | null>): Promise<boolean> => {
    try {
      const clear = Object.keys(v).filter((k) => v[k] == null);
      const { plan, queued } = await saveLog({ date: today, fields: Object.fromEntries(Object.entries(v).map(([k, n]) => [k, n == null ? '' : String(n)])), exercises: {}, supps: {}, ...(clear.length ? { clear } : {}) });
      if (plan.skipped.length) { toast(`Not saved: ${plan.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}`); return false; }
      hold(v);
      if (queued) toast("Saved on this device; it's sent when you're back online");
      return true;
    } catch (e) { toast(errorText(e)); return false; }
  };

  /** Reps or minutes of one move, saved the way the Exercise tab saves them. */
  const reps = async (move: string, unit: string, n: number | null, had: number): Promise<boolean> => {
    // An earlier day keeps its own target and weight: today's level says nothing about it.
    const level = past ? undefined : model.exercise.levels.get(move);
    try {
      if (BUILT_IN.includes(move)) {
        const { queued } = await saveLog({
          date: today, fields: {}, supps: {}, exercises: { [move]: n == null ? '' : String(n) },
          ...(level?.level ? { targets: { [move]: level.level } } : {}),
          ...(n && level?.kg != null ? { kg: { [move]: level.kg } } : {}),
          ...(n == null ? { clear: [move] } : {}),
        });
        // Only dumbbells have a weight column in Tracking: other moves keep the day's kg in the Exercise log.
        if (n && level?.kg != null && !model.cols.exercises.find((e) => e.def.key === move)?.weight) await addExLog([{ date: today, exercise: move, amount: 0, unit, kg: level.kg }]);
        if (queued) toast("Saved on this device; it's sent when you're back online");
      } else {
        const more = Math.round(((n ?? 0) - had) * 100) / 100;
        if (more < 0) { toast('This move is logged in sets, so it can only go up here. Take a set off on the Data page.'); return false; }
        await addExLog([{ date: today, exercise: move, amount: more, unit, kg: level?.kg ?? null }]);
      }
      hold({ [move]: n });
      return true;
    } catch (e) { toast(errorText(e)); return false; }
  };
  return { justSaved, answer, numbers, reps };
}

export function TodoCard({ model, compact, date }: { model: Model; compact?: boolean; date?: IsoDate }) {
  const app = useApp();
  const past = !!date && date < todayIso();
  const today = past ? date : todayIso();
  // Looks at the clock again every minute, so a row comes up when it's time.
  const [now, setNow] = useState(minutesNow);
  useEffect(() => {
    const id = setInterval(() => setNow(minutesNow()), 60_000);
    return () => clearInterval(id);
  }, []);
  const { justSaved, answer, numbers, reps } = useSaves(model, today, past);
  const { takeUsual, takeAll } = useTicks(past ? today : undefined);
  const water = quickWater(model, app);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState<'later' | 'some' | null>(null);
  const [edit, setEdit] = useState<TodayRow | null>(null);
  const [fix, setFix] = useState<RecentTake | null>(null);
  const [extra, setExtra] = useState(false);
  const [drink, setDrink] = useState(false);
  const list = past ? pastList(model, today) : todayList(model, today, now, justSaved);
  const saved = model.checkins.find((c) => c.date === today);
  const hasSupps = model.supps.items.length > 0;
  const warnings = hasSupps ? suppWarnings(model, today) : [];

  const tap = (i: ListItem) => {
    if (i.kind === 'supp') {
      // A ticked one opens its amount, so a second tap never unticks it by accident.
      const t = i.row.take;
      if (i.value == null && !past) void takeUsual(i.row.item, i.row.slot);
      else if (i.value == null) setOpen(open === i.id ? null : i.id);
      // An earlier day opens the same sheet as "Last 2 days": time, amount, day or delete.
      else if (past && t) setFix(recentTakes(model.supps.log, [today]).find((g) => g.time === t.time && g.slot === t.slot && g.bottle === (t.bottle ?? '') && g.rows.some((r) => keyOf(r.name) === keyOf(t.name))) ?? null);
      else setEdit(i.row);
    } else setOpen(open === i.id ? null : i.id);
  };
  const close = (ok: boolean) => { if (ok) setOpen(null); };

  const pill = (i: ListItem) => {
    const on = i.value != null;
    const label = i.kind === 'supp' ? (on ? `${i.name}, ${i.value}, change` : past ? `${i.name}, not entered` : `Take ${i.name}`) : on ? `${i.name} ${i.value}, change` : `Enter ${i.name.toLowerCase()}`;
    return (
      <button key={i.id} type="button" class={`todo-pill${on ? ' on' : ''}${open === i.id ? ' open' : ''}`} aria-label={label} aria-expanded={i.kind === 'supp' && (on || !past) ? undefined : open === i.id} onClick={() => tap(i)}>
        {i.name} {on ? <strong>{i.value}</strong> : i.hint ? <span class="muted">{i.hint}</span> : <span class="plus" aria-hidden="true">+</span>}
      </button>
    );
  };

  const box = (i: ListItem, part?: Part) => {
    let body;
    if (i.kind === 'question') {
      const pick = async (v: number | undefined) => {
        // With symptoms the box stays open, to say which ones.
        const stay = i.check.key === 'allergy' && (v ?? 0) > 0;
        close(await answer(i.part, { values: { [i.check.key]: v } }) && !stay);
      };
      body = (
        <>
          <ItemRow it={i.check} value={i.answer ?? undefined} onPick={pick} />
          {i.check.key === 'allergy' && (i.answer ?? 0) > 0 && <AllergyExtras model={model} date={today} symptoms={saved?.symptoms ?? []} setSymptoms={(symptoms) => void answer(i.part, { symptoms })} />}
        </>
      );
    } else if (i.kind === 'tags' && part) {
      const tags = saved?.tags ?? [];
      body = (
        <div class="chips" role="group" aria-label="Day tags">
          {[...new Set([...tagsFrom(model.settings.checkinTags), ...tags])].map((t) => {
            const on = tags.includes(t);
            return <button key={t} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => void answer(part, { tags: on ? tags.filter((x) => x !== t) : [...tags, t] })}>{t}</button>;
          })}
        </div>
      );
    } else if (i.kind === 'note' && part) {
      body = <NoteBox note={saved?.note ?? ''} onSave={async (note) => close(await answer(part, { note }))} />;
    } else if (i.kind === 'supp') {
      body = <TimeBox start={usualTime(i.usual, i.row.slot)} onSave={(time) => { setOpen(null); void takeUsual(i.row.item, i.row.slot, time); }} />;
    } else if (i.kind === 'number') {
      body = (
        <>
          <NumberBox fields={[{ label: `${i.name}${i.unit ? ` (${i.unit})` : ''}`, value: i.number }]} onSave={async ([n]) => close(await numbers({ [i.field]: n }))} />
          {i.scale && hasScale(model.map, model.settings) && <a class="small" href={`#/data/${today}`} style={{ fontWeight: 600 }}>Body fat, water, muscle and the rest ›</a>}
        </>
      );
    } else if (i.kind === 'bp') {
      const keys = ['bpAmSys', 'bpAmDia', 'bpAmPulse'];
      body = <NumberBox fields={['Sys', 'Dia', 'Pulse'].map((label, k) => ({ label, value: i.nums[k], whole: true }))} onSave={async (v) => close(await numbers(Object.fromEntries(keys.map((k, n) => [k, v[n]]).filter(([, x], n) => x !== i.nums[n]))))} />;
    } else if (i.kind === 'reps') {
      body = (
        <>
          <NumberBox fields={[{ label: `${i.name}${i.unit === 'min' ? ' (min)' : ''}${i.hint ? `, target ${i.hint}` : ''}`, value: i.number || null, whole: i.unit !== 'min' }]} onSave={async ([n]) => close(await reps(i.move, i.unit, n, i.number ?? 0))} />
          <a class="small" href="#/exercise" style={{ fontWeight: 600 }}>Sets, timer and weights ›</a>
        </>
      );
    }
    return (
      <div class="todo-open stack" style={{ gap: '8px' }}>
        {body}
        <div class="between small">
          {part && !past ? <a href={`#/quick/checkin/${part}`} style={{ fontWeight: 600 }}>All questions ›</a> : <span />}
          <button type="button" class="btn small-btn soft" onClick={() => setOpen(null)}>Close</button>
        </div>
      </div>
    );
  };

  const row = (r: ListRow) => {
    if (r.link) {
      const { kind, href, detail, cta, done } = r.link;
      return (
        <li key={r.key} class="todo-row">
          <Tick on={done} />
          <div class="between todo-main">
            <a href={href} style={{ color: 'inherit' }}><span class="todo-label">{r.title}</span> <span class="small muted">{detail}</span></a>
            {kind === 'drinks' && past ? <button type="button" class="btn small-btn" aria-expanded={drink} onClick={() => setDrink(!drink)}>{drink ? 'Close' : '+ Drink'}</button>
              : kind === 'drinks' ? <button type="button" class="btn small-btn" aria-label={`Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`} onClick={water.add}>+ {water.button.label}</button>
              : cta && !done ? <a class="btn small-btn" href={href}>{cta}</a> : null}
          </div>
          {kind === 'drinks' && past && drink && <div class="todo-wide"><DrinkForm model={model} date={today} title="Add a drink" onDone={() => setDrink(false)} /></div>}
        </li>
      );
    }
    const missing = r.items.filter((i) => i.value == null && !i.optional);
    const toTake = missing.flatMap((i) => (i.kind === 'supp' && i.bucket !== 'some' ? [i] : []));
    const opened = r.items.find((i) => i.id === open);
    return (
      <li key={r.key} class="todo-row">
        <Tick on={!missing.length} />
        <div class="todo-main">
          <div class="between">
            <span><span class="todo-label">{r.title}</span>{r.note && <span class="small muted"> {r.note}</span>}</span>
            {toTake.length > 1 && <button type="button" class="btn small-btn" onClick={() => takeAll(toTake.map((i) => i.row), past ? (r) => { const i = toTake.find((x) => x.row === r); return usualTime(i!.usual, r.slot); } : undefined)}>Take all {toTake.length}</button>}
          </div>
          <div class="todo-pills">{r.items.map(pill)}</div>
          {opened && box(opened, r.part)}
        </div>
      </li>
    );
  };

  const fold = (k: 'later' | 'some', title: string, rows: ListRow[]) => rows.length > 0 && (
    <div key={k}>
      <button type="button" class="todo-fold" aria-expanded={shown === k} onClick={() => setShown(shown === k ? null : k)}>
        <span><span class="todo-label">{title}</span> <span class="small muted">{rows.map((r) => (r.key === 'supps' ? r.items.map((i) => i.name).join(', ') : r.title.toLowerCase())).join(', ')}</span></span>
        <span class="small todo-show">{shown === k ? 'Hide' : 'Show'}</span>
      </button>
      {shown === k && <ul class="plain todo-list">{rows.map(row)}</ul>}
    </div>
  );

  return (
    <div class={compact ? 'rn-box todo compact' : `card todo${past ? ' past' : ''}`}>
      {compact && <MissedYesterday model={model} />}
      <div class="between"><b>{past ? dayName(today) : 'To do today'}</b><span class="small muted" style={{ fontWeight: 600 }}>{list.toEnter ? `${list.toEnter} ${past ? 'missed' : 'to enter'}` : 'All entered'}</span></div>
      {list.now.length > 0 && (
        <>
          {list.toEnter > 0 && <div class="todo-group-label now">{past ? 'Not entered' : 'You usually enter these by now'}</div>}
          <ul class="plain todo-list">{list.now.map(row)}</ul>
        </>
      )}
      {list.entered.length > 0 && (
        <>
          <div class="todo-group-label">{past ? 'Entered' : 'Entered today'}</div>
          <ul class="plain todo-list">{list.entered.map(row)}</ul>
        </>
      )}
      {warnings.map((w) => <div key={w} class="banner warn small">{w}</div>)}
      <div class="todo-folds">
        {fold('later', 'Later', list.later)}
        {fold('some', 'Some days', list.some)}
      </div>
      {hasSupps && (
        <div class="between small todo-foot">
          <button type="button" class="btn small-btn soft" aria-expanded={extra} onClick={() => setExtra(!extra)}>{extra ? 'Close' : '+ Extra dose'}</button>
          <a href="#/supplements" style={{ fontWeight: 600 }}>All supplements ›</a>
        </div>
      )}
      {extra && <ExtraDose model={model} date={past ? today : undefined} slot={now < 11 * 60 ? 'am' : now < 16 * 60 ? 'lunch' : 'bed'} onDone={() => setExtra(false)} />}
      {edit && <AmountSheet model={model} row={edit} date={past ? today : undefined} onClose={() => setEdit(null)} />}
      {fix && <EditTake model={model} g={fix} onClose={() => setFix(null)} />}
    </div>
  );
}

/** "Today", "Yesterday" or "Thu 24 Dec". */
export function dayName(date: IsoDate): string {
  const today = todayIso();
  return date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatWithDay(date);
}

/** Yesterday or today, with arrows for older days. */
export function DaySwitch({ date }: { date: IsoDate }) {
  const today = todayIso();
  const past = date < today;
  const other = past ? date : addDays(today, -1);
  const href = (d: IsoDate) => (d >= today ? '#/today' : `#/today/${d}`);
  return (
    <div class="day-switch">
      <a class="btn" href={href(addDays(date, -1))} aria-label="Day before">‹</a>
      <div class="seg wide" role="group" aria-label="Day">
        <a class="seg-link" href={href(other)} aria-current={past ? 'date' : undefined}>{dayName(other)}</a>
        <a class="seg-link" href="#/today" aria-current={past ? undefined : 'date'}>Today</a>
      </div>
      {past ? <a class="btn" href={href(addDays(date, 1))} aria-label="Day after">›</a> : <span class="btn off" aria-hidden="true">›</span>}
    </div>
  );
}

const HIDDEN_KEY = 'hd.missedHidden';

/** "3 missed yesterday", until they're filled in or you hide it for the day. */
export function MissedYesterday({ model }: { model: Model }) {
  const day = addDays(todayIso(), -1);
  const [, redraw] = useState(0);
  let hidden = '';
  try { hidden = localStorage.getItem(HIDDEN_KEY) ?? ''; } catch { /* no storage: it just stays */ }
  if (hidden === day) return null;
  const n = pastList(model, day).toEnter;
  if (!n) return null;
  const hide = () => {
    try { localStorage.setItem(HIDDEN_KEY, day); } catch { /* as above */ }
    redraw((x) => x + 1);
  };
  return (
    <div class="missed">
      <a href={`#/today/${day}`}><b>{n} missed yesterday</b><span>Fill in ›</span></a>
      <button type="button" class="btn quiet" aria-label="Hide until tomorrow" onClick={hide}>×</button>
    </div>
  );
}
