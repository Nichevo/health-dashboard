import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { takesReplaced, type Model, type SuppOp } from '../data/store';
import { addDays, formatShort, isIsoDate, todayIso, type IsoDate } from '../data/dates';
import { Tile } from '../ui/Tile';
import { STATUS_LABEL, fmtAmount, vsPlan, type SuppStatus, type SuppTake } from '../data/supplements';
import { bottlesFor, countsForSeveral, expiryState, forNames, splitTake, unitWord, type Bottle } from '../data/bottles';
import { BottlesPage, NewBottlePage, leftIn } from './Bottles';
import { EditTake, RecentTakesCard } from './SuppRecent';
import { takeGroup, type RecentTake } from '../calc/suppRecent';
import { suppUsualTime, takenTimes } from '../calc/todayList';
import { DaySwitch, dayName } from '../ui/DaySwitch';
import { SLOT_LABEL, SLOT_ORDER, amountStep, dueOn, keyOf, knownSlot, ruleLabel, slotOf, suppStats, todayView, type Slot, type SuppItem, type TodayRow } from '../calc/supplements';

// Supplements: the Today card (due vs taken, tap to take your usual amount,
// tap the amount to change it), My supplements (Taking / As needed / Paused)
// and one supplement's page. Ticks go to the Supplement log tab and the usual
// x in Tracking; statuses and usual amounts go to the Supplement list tab.

const nowHm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayShort = (d: IsoDate) => new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
const pills = (n: number) => { const v = Math.round(n * 100) / 100; return `${v} ${v === 1 ? 'pill' : 'pills'}`; };
const href = (it: SuppItem) => `#/supplements/${encodeURIComponent(it.name)}`;

/**
 * The bottle a tick uses. Bottles where this is the main supplement come first
 * (the one you used last, else the newest), so a mixed tablet that also holds
 * some of it doesn't take over; otherwise any open bottle that counts for it.
 */
export function currentBottle(model: Model, it: SuppItem): Bottle | null {
  const open = bottlesFor(model.supps.bottles, it.name).filter((b) => !b.finished);
  if (!open.length) return null;
  const lastOf = (set: Bottle[]) => {
    const names = new Set(set.map((b) => keyOf(b.name)));
    const last = [...model.supps.log].reverse().find((t) => t.bottle && keyOf(t.name) === it.key && names.has(keyOf(t.bottle)))?.bottle;
    return last ? set.find((b) => keyOf(b.name) === keyOf(last)) : undefined;
  };
  const main = open.filter((b) => keyOf(forNames(b)[0] ?? '') === it.key);
  return lastOf(main) ?? main[0] ?? lastOf(open) ?? open[0];
}

/** Ticks for one day: today with the time now, unless a day and time are given. */
export function useTicks(day?: IsoDate) {
  const { model, supp, toast } = useApp();
  const today = day ?? todayIso();
  const run = async (f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  const takesFor = (it: SuppItem) => (model?.supps.log ?? []).filter((t) => t.date === today && keyOf(t.name) === it.key);
  const xOn = (it: SuppItem) => !!(it.column && model?.byDate.get(today)?.supps[it.column.name]);
  const take = (it: SuppItem, slot: Slot, amount: number | null, unit: string, time = nowHm()) => run(async () => {
    const t: Omit<SuppTake, 'row'> = {
      date: today, time, name: it.name, amount, unit,
      pills: it.pill && amount != null ? Math.round((amount / it.pill) * 100) / 100 : null,
      slot: SLOT_LABEL[slot], vsPlan: vsPlan(amount, unit, it.range), source: 'App', note: '',
    };
    await supp({ kind: 'take', take: t }, it.column && !xOn(it) ? { column: it.column.name, on: true } : undefined);
  });
  const items = model?.supps.items ?? [];
  const find = (name: string) => items.find((i) => i.key === keyOf(name));
  /**
   * `n` capsules (or tablets…) of a bottle: one log row per supplement it holds,
   * and the Tracking x for every supplement the bottle counts for. It replaces
   * this slot's earlier take of the same bottle, or of another bottle that is
   * only for this supplement; takes from mixed bottles stay and add up.
   */
  const takeBottle = (it: SuppItem, slot: Slot, b: Bottle, n: number, time = nowHm()) => run(async () => {
    const label = SLOT_LABEL[slot];
    const takes: Omit<SuppTake, 'row'>[] = splitTake(b, n, (name) => find(name)?.unit ?? '').map((p) => {
      const item = find(p.name);
      return {
        date: today, time, name: keyOf(p.name) === it.key ? it.name : item?.name ?? p.name, amount: p.amount, unit: p.unit,
        pills: n, slot: label, vsPlan: item ? vsPlan(p.amount, p.unit, item.range) : '', source: 'App', note: '', bottle: b.name,
      };
    });
    const swap = bottlesFor(model?.supps.bottles ?? [], it.name).filter((x) => !countsForSeveral(x)).map((x) => x.name);
    const covers = [it, ...forNames(b).map(find)].filter((x, i, a): x is SuppItem => !!x && a.findIndex((y) => y?.key === x.key) === i);
    const xs = covers.filter((x) => x.column && !xOn(x)).map((x) => ({ column: x.column!.name, on: true }));
    await supp({ kind: 'takes', date: today, slot: label, clear: [it.name], bottles: [...new Set([b.name, ...swap])], takes }, xs);
  });
  /** Your usual: from the current bottle when there is one, else the usual amount. */
  const takeUsual = (it: SuppItem, slot: Slot, time?: string) => {
    const b = model ? currentBottle(model, it) : null;
    return b ? takeBottle(it, slot, b, b.usual, time) : take(it, slot, it.usual, it.unit, time);
  };
  const untake = (it: SuppItem, slot: Slot | null) => run(async () => {
    const label = slot ? SLOT_LABEL[slot] : '';
    const others = takesFor(it).filter((t) => label && t.slot !== label);
    const fromBottle = takesFor(it).filter((t) => t.bottle && (!label || t.slot === label));
    if (fromBottle.length) {
      // Unticking a bottle take removes the whole tablet (every supplement it
      // logged), and the x of each supplement it counted for that has nothing else today.
      const used = [...new Set(fromBottle.map((t) => t.bottle!))];
      const slots = [...new Set(takesFor(it).filter((t) => !label || t.slot === label).map((t) => t.slot))];
      const ops: Extract<SuppOp, { kind: 'takes' }>[] = slots.map((s) => ({ kind: 'takes', date: today, slot: s, clear: [it.name], bottles: used, takes: [] }));
      const gone = ops.map(takesReplaced);
      const left = (model?.supps.log ?? []).filter((t) => t.date === today && !gone.some((g) => g(t)));
      const bottles = model?.supps.bottles ?? [];
      const covers = [it, ...used.flatMap((n) => bottles.filter((b) => keyOf(b.name) === keyOf(n)).flatMap(forNames)).map(find)]
        .filter((x, i, a): x is SuppItem => !!x && a.findIndex((y) => y?.key === x.key) === i);
      const xOff = covers.filter((x) => x.column && xOn(x) && !left.some((t) => keyOf(t.name) === x.key)).map((x) => ({ column: x.column!.name, on: false }));
      for (let i = 0; i < ops.length; i++) await supp(ops[i], i === ops.length - 1 ? xOff : undefined);
      return;
    }
    await supp({ kind: 'untake', date: today, name: it.name, slot: others.length ? label : '' }, it.column && xOn(it) && !others.length ? { column: it.column.name, on: false } : undefined);
  });
  /** Take all of these, each in its own slot: a bottle that counts for several supplements ticks them together, so they aren't ticked twice. */
  const takeAll = (rows: TodayRow[], timeOf?: (r: TodayRow) => string) => {
    const done = new Set<string>();
    for (const r of rows) {
      if (done.has(r.item.key)) continue;
      const b = model ? currentBottle(model, r.item) : null;
      for (const n of b ? forNames(b) : []) done.add(keyOf(n));
      void takeUsual(r.item, r.slot, timeOf?.(r));
    }
  };
  return { take, takeBottle, takeUsual, takeAll, untake };
}

// ---------- Today ----------

/** What time a supplement was taken on an earlier day, starting from your usual. */
export function TimeBox({ start, onSave }: { start: string; onSave: (time: string) => void }) {
  const [time, setTime] = useState(start);
  return (
    <form class="todo-nums" onSubmit={(e) => { e.preventDefault(); if (time) onSave(time); }}>
      <label class="field">About what time?<input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} /></label>
      <button class="btn primary" type="submit" disabled={!time}>Taken</button>
    </form>
  );
}

/** Due and taken, for today or an earlier day (`date`). On an earlier day a tick asks what time it was. */
export function SuppTodayCard({ model, date }: { model: Model; date?: IsoDate }) {
  const today = date ?? todayIso();
  const { takeUsual, takeAll, untake } = useTicks(date);
  const [edit, setEdit] = useState<TodayRow | null>(null);
  const [fix, setFix] = useState<RecentTake | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [extra, setExtra] = useState(false);
  const items = model.supps.items;
  if (!items.length) return null;
  const v = todayView(items, model.supps.log, model.byDate.get(today), today);
  if (!v.due && !v.needed.length && !v.later.length) {
    return (
      <a class="card between" href="#/supplements" style={{ color: 'inherit' }}>
        <span><b>Supplements</b><br /><span class="small muted">Nothing set to Taking. Tap to choose what you take.</span></span>
        <span aria-hidden="true">›</span>
      </a>
    );
  }
  const left = v.due - v.done;
  const usualTime = (r: Pick<TodayRow, 'item' | 'slot'>) => suppUsualTime(model, r.item, r.slot, today);
  const idOf = (r: Pick<TodayRow, 'item' | 'slot'>) => `${r.item.key}:${r.slot}`;
  // A logged dose of an earlier day opens with its time, amount and day, so nothing is lost by a stray tap.
  const change = (r: TodayRow) => { const g = date && r.take ? takeGroup(model.supps.log, r.take) : null; if (g) setFix(g); else setEdit(r); };
  const tick = (r: TodayRow) => {
    if (date && r.taken) change(r);
    else if (date) setAsking(asking === idOf(r) ? null : idOf(r));
    else if (r.taken) void untake(r.item, r.xOnly ? null : r.slot);
    else void takeUsual(r.item, r.slot);
  };
  const ask = (r: Pick<TodayRow, 'item' | 'slot'>) => asking === idOf(r) && !!date && (
    <div class="todo-open supp-ask"><TimeBox key={idOf(r)} start={usualTime(r)} onSave={(time) => { setAsking(null); void takeUsual(r.item, r.slot, time); }} /></div>
  );
  const chip = ({ item, take, taken }: (typeof v.needed)[number]): TodayRow => ({ item, slot: take && knownSlot(take.slot) ? slotOf(take.slot) : 'any', taken, amount: take?.amount ?? item.usual, unit: take?.unit || item.unit, take, xOnly: taken && !take });
  return (
    <div class="card supp-card">
      <div class="between">
        <h2 style={{ margin: 0, fontSize: '17px' }}>{date ? dayName(date) : 'Supplements'}</h2>
      </div>
      {v.due > 0 && (
        <div>
          <div class="between small" style={{ margin: '8px 0 6px' }}>
            <span><b>{v.done} of {v.due}</b> {date ? 'due that day taken' : 'due today taken'}</span>
            <span class="muted">{left === 0 ? 'All done' : `${left} ${date ? 'not entered' : 'still due'}`}</span>
          </div>
          <div class="supp-bar" role="img" aria-label={`${v.done} of ${v.due} taken`}><div style={{ width: `${(v.done / v.due) * 100}%` }} /></div>
        </div>
      )}
      {v.slots.map(({ slot, rows }) => {
        const open = rows.filter((r) => !r.taken);
        return (
          <div key={slot} class="supp-slot">
            <div class="between">
              <span class="supp-slot-label">{SLOT_LABEL[slot]}</span>
              {open.length > 1 && <button class="btn small-btn" onClick={() => takeAll(open, date ? usualTime : undefined)}>Take all</button>}
            </div>
            {rows.map((r) => (
              <div key={r.item.key + slot}>
                <SuppRow model={model} r={r} date={today} onToggle={() => tick(r)} onEdit={() => change(r)} />
                {!r.taken && ask(r)}
              </div>
            ))}
          </div>
        );
      })}
      {v.warnings.map((w) => <div key={w} class="banner warn small">{w}</div>)}
      {v.later.length > 0 && (
        <div class="supp-slot">
          <span class="supp-slot-label">{date ? 'Not due that day' : 'Not due today'}</span>
          {v.later.map(({ item, next }) => (
            <a key={item.key} class="supp-later" href={href(item)}>
              <span><b>{item.name}</b><br /><span class="small muted">{ruleLabel(item.rule)}{item.takenDays.length ? ` · last ${dayShort(item.takenDays[item.takenDays.length - 1])}` : ''}</span></span>
              <span class="small" style={{ fontWeight: 600 }}>{next ? `Next ${dayShort(next)}` : ''}</span>
            </a>
          ))}
        </div>
      )}
      {v.needed.length > 0 && (
        <div class="supp-slot">
          <span class="supp-slot-label">As needed</span>
          <div class="chips">
            {v.needed.map((n) => {
              const { item, taken } = n;
              const at = taken ? takenTimes(model.supps.log, item, 'any', today) : '';
              return (
                <button key={item.key} class="chip" aria-pressed={taken ? 'true' : 'false'} onClick={() => (date ? tick(chip(n)) : taken ? untake(item, null) : takeUsual(item, 'any'))}>
                  {item.name}{at ? ` · ${at}` : taken ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
          {v.needed.map((n) => !n.taken && <div key={n.item.key}>{ask(chip(n))}</div>)}
        </div>
      )}
      <button type="button" class="btn small-btn" style={{ margin: '10px 0' }} aria-expanded={extra} onClick={() => setExtra(!extra)}>{extra ? 'Close' : '+ Another supplement or extra dose'}</button>
      {extra && <ExtraDose model={model} date={date} slot="am" onDone={() => setExtra(false)} />}
      <div class="small muted">{date ? "Tap a circle to add it with the time. Tap one you took to change its time or amount, or to delete it." : 'Tap the circle to take your usual amount. Tap the amount to change it or pick another bottle.'}</div>
      {edit && <AmountSheet model={model} row={edit} date={date} onClose={() => setEdit(null)} />}
      {fix && <EditTake model={model} g={fix} onClose={() => setFix(null)} />}
    </div>
  );
}

const SLOT_WORD: Record<Slot, string> = { am: 'AM', lunch: 'Lunch', bed: 'Bed', fasting: 'Fasting', any: '' };

/** An extra dose of anything, at any time of day; optionally made part of your usual. */
export function ExtraDose({ model, slot: slot0, date, onDone }: { model: Model; slot: Slot; date?: IsoDate; onDone: () => void }) {
  const { saveSuppSettings, toast } = useApp();
  const { take } = useTicks(date);
  // On an earlier day the time now means nothing, so it's asked.
  const [time, setTime] = useState('12:00');
  const items = model.supps.items.filter((i) => i.status !== 'paused' && !(i.viaBottle && i.status !== 'taking'));
  const [key, setKey] = useState(items[0]?.key ?? '');
  const it = items.find((i) => i.key === key) ?? null;
  const [amount, setAmount] = useState<number | null>(it?.usual ?? 1);
  const [slot, setSlot] = useState<Slot>(slot0);
  const [usual, setUsual] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!it) return null;
  const step = amountStep(it);
  const choose = (k: string) => { setKey(k); setAmount(items.find((i) => i.key === k)?.usual ?? 1); };
  const already = it.slots.includes(slot);
  const save = async () => {
    setBusy(true);
    try {
      await take(it, slot, amount, it.unit, date ? time : undefined);
      if (usual && !already) {
        const slots = [...it.slots.filter((x) => x !== 'any'), slot];
        const timing = SLOT_ORDER.filter((x) => slots.includes(x)).map((x) => SLOT_WORD[x]).filter(Boolean).join(', ') + (it.withFood ? ', with food' : '');
        await saveSuppSettings([{ name: it.name, timing }]);
        toast(`${it.name}: now ${SLOT_ORDER.filter((x) => slots.includes(x)).map((x) => SLOT_LABEL[x].toLowerCase()).join(' and ')} every day`);
      }
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <div class="extra-box stack" style={{ gap: '10px' }}>
      <label class="field">Supplement
        <select value={key} onChange={(e) => choose((e.target as HTMLSelectElement).value)}>
          {items.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
        </select>
      </label>
      <div class="row" style={{ gap: '8px', alignItems: 'center' }}>
        <button class="btn" type="button" aria-label="Less" onClick={() => setAmount(Math.max(0, Math.round(((amount ?? 0) - step) * 1000) / 1000))}>−</button>
        <b style={{ minWidth: '90px', textAlign: 'center' }}>{fmtAmount(amount, it.unit)}</b>
        <button class="btn" type="button" aria-label="More" onClick={() => setAmount(Math.round(((amount ?? 0) + step) * 1000) / 1000)}>+</button>
      </div>
      <div class="chips" role="group" aria-label="When">
        {(['am', 'lunch', 'bed'] as Slot[]).map((x) => <button key={x} type="button" class="chip" aria-pressed={slot === x ? 'true' : 'false'} onClick={() => setSlot(x)}>{SLOT_LABEL[x]}</button>)}
      </div>
      {date && <label class="field">Time<input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} /></label>}
      {!already && (
        <label class="row small" style={{ gap: '8px', alignItems: 'flex-start' }}>
          <input type="checkbox" checked={usual} onChange={(e) => setUsual((e.target as HTMLInputElement).checked)} />
          <span>Make it my usual: also at {SLOT_LABEL[slot].toLowerCase()} every day</span>
        </label>
      )}
      <button class="btn primary" type="button" disabled={busy || !amount || !time} onClick={save}>{busy ? 'Saving…' : 'Save dose'}</button>
      <div class="small muted">Saved as its own row in the Supplement log with the time of day. Tracking keeps one x for the day.</div>
    </div>
  );
}

function SuppRow({ model, r, date, onToggle, onEdit }: { model: Model; r: TodayRow; date: IsoDate; onToggle: () => void; onEdit: () => void }) {
  const it = r.item;
  const cur = currentBottle(model, it);
  const usedBottle = r.take?.bottle ? model.supps.bottles.find((b) => keyOf(b.name) === keyOf(r.take!.bottle!)) ?? null : null;
  const b = r.taken ? usedBottle : cur;
  const n = r.taken ? r.take?.pills ?? b?.usual ?? 1 : b?.usual ?? 1;
  const differs = r.taken && r.take && !usedBottle && r.amount != null && it.usual != null && Math.abs(r.amount - it.usual) > 1e-9;
  const sub = r.extra
    ? 'Extra dose'
    : r.from
    ? `From ${r.from.join(' + ')}`
    : b
    ? `${b.name} · ${unitWord(n, b.per)}`
    : [ruleLabel(it.rule), it.withFood ? 'with food' : '', it.plan?.dose ? `plan ${it.plan.dose}` : ''].filter(Boolean).join(' · ');
  const at = r.taken ? takenTimes(model.supps.log, it, r.slot, date) : '';
  const also = usedBottle && r.take ? model.supps.log.filter((t) => t.date === r.take!.date && t.slot === r.take!.slot && t.bottle && keyOf(t.bottle) === keyOf(usedBottle.name) && keyOf(t.name) !== it.key) : [];
  return (
    <>
    {rowView()}
    {also.length > 0 && <div class="small muted" style={{ padding: '0 0 6px 52px' }}>Also from this bottle: {also.map((t) => `${t.name} ${fmtAmount(t.amount, t.unit)}`).join(', ')}</div>}
    </>
  );
  function rowView() {
  return (
    <div class="supp-row">
      <button class={`supp-check${r.taken ? ' on' : ''}`} aria-pressed={r.taken ? 'true' : 'false'} aria-label={`${r.taken ? 'Untick' : 'Take'} ${it.name}`} onClick={onToggle}>
        <span>{r.taken && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}</span>
      </button>
      <a href={href(it)} class="supp-name">
        <div>{it.name}</div>
        <div class="small muted">{at && <b class="good">{at} · </b>}{sub}</div>
      </a>
      <button class={`supp-amt${differs ? ' differs' : r.taken ? ' on' : ''}`} onClick={onEdit}>
        {r.taken ? fmtAmount(r.amount, r.unit) : b ? `Due · ${unitWord(b.usual, b.per)}` : `Due · ${fmtAmount(it.usual, it.unit)}`}
      </button>
    </div>
  );
  }
}

export function AmountSheet({ model, row, date, onClose }: { model: Model; row: TodayRow; date?: IsoDate; onClose: () => void }) {
  const { saveSuppSettings, toast } = useApp();
  const { take, takeBottle, untake } = useTicks(date);
  // An earlier day asks the time, starting from the one it has or your usual.
  const [at, setAt] = useState(() => (date ? row.take?.time || (row.taken ? '' : suppUsualTime(model, row.item, row.slot, date)) : ''));
  const time = date ? at : undefined;
  const it = row.item;
  const all = bottlesFor(model.supps.bottles, it.name);
  const usedName = row.take?.bottle ?? '';
  const choices = all.filter((b) => !b.finished || keyOf(b.name) === keyOf(usedName));
  const start = row.taken ? choices.find((b) => usedName && keyOf(b.name) === keyOf(usedName)) ?? null : currentBottle(model, it);
  const [pick, setPick] = useState<string>(start?.id ?? '');
  const b = choices.find((x) => x.id === pick) ?? null;
  const [count, setCount] = useState<number>(row.taken && start ? row.take?.pills ?? start.usual : start?.usual ?? 1);
  const choose = (x: Bottle | null) => { setPick(x?.id ?? ''); if (x) setCount(x.usual); };
  const splits = b ? splitTake(b, count, (name) => model.supps.items.find((i) => i.key === keyOf(name))?.unit ?? '') : [];
  const mine = splits.find((p) => keyOf(p.name) === it.key);
  const bCheck = mine ? vsPlan(mine.amount, mine.unit, it.range) : '';
  const [amount, setAmount] = useState<number>(row.amount ?? it.usual ?? 1);
  const [makeUsual, setMakeUsual] = useState(false);
  const step = amountStep(it);
  const unit = row.unit || it.unit;
  const quick: { v: number; label: string }[] = [];
  const add = (v: number | null, label: string) => { if (v != null && v > 0 && !quick.some((q) => Math.abs(q.v - v) < 1e-9)) quick.push({ v, label }); };
  add(it.usual, `Usual · ${fmtAmount(it.usual, unit)}`);
  if (it.pill) { add(it.pill, `1 pill · ${fmtAmount(it.pill, unit)}`); add(it.pill * 2, `2 pills · ${fmtAmount(it.pill * 2, unit)}`); }
  const check = vsPlan(amount, unit, it.range);
  const planText = it.plan?.dose ? `Plan: ${it.plan.dose}.` : 'Not on the plan.';
  const planLine = check === 'Above' ? `Above the plan (${it.plan?.dose}). It's saved as you took it.` : check === 'Below' ? `Below the plan (${it.plan?.dose}).` : check === 'Within' ? `${planText} Within the plan.` : planText;
  const save = async () => {
    onClose();
    if (b) { await takeBottle(it, row.slot, b, count, time); return; }
    await take(it, row.slot, amount, unit, time);
    if (makeUsual) {
      try { await saveSuppSettings([{ name: it.name, usual: amount, unit }]); toast(`${it.name}: usual amount now ${fmtAmount(amount, unit)}`); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    }
  };
  return (
    <div class="supp-sheet" role="dialog" aria-modal="true" aria-label={`${it.name} amount`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="supp-sheet-body stack">
        <div>
          <div style={{ fontSize: '18px', fontWeight: 700 }}>{it.name}</div>
          <div class="small muted">{choices.length ? 'Which bottle, and how many?' : `How much did you take${date ? '' : ' today'}?`}</div>
        </div>
        {choices.length > 0 && (
          <div class="stack" style={{ gap: '8px' }}>
            {choices.map((x) => (
              <button key={x.id} class="bottle-pick" aria-pressed={pick === x.id ? 'true' : 'false'} onClick={() => choose(x)}>
                <span class="dot" />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>{x.name}</span>
                  <span class="small muted" style={{ display: 'block' }}>{x.ings.length > 1 ? `Mixed: ${x.ings.map((g) => g.countsAs).join(', ')}` : `${fmtAmount(x.ings[0]?.amount ?? null, x.ings[0]?.unit ?? '')} per ${x.per}`}{(() => { const l = leftIn(model, x); return l ? ` · about ${Math.round(l.left)} left` : ''; })()}{(() => { const e = expiryState(x.expires, todayIso()); return e === 'expired' ? ' · expired' : e === 'soon' ? ' · expires soon' : ''; })()}</span>
                </span>
              </button>
            ))}
            <button class="bottle-pick" aria-pressed={pick === '' ? 'true' : 'false'} onClick={() => choose(null)}>
              <span class="dot" />
              <span><span style={{ display: 'block', fontWeight: 600 }}>No bottle, just an amount</span></span>
            </button>
          </div>
        )}
        <a class="small" href={`#/supplements/bottles/new/${encodeURIComponent(it.name)}`} onClick={onClose} style={{ fontWeight: 600 }}>+ New bottle (photo of the label)</a>
        {b && (
          <>
            <div class="supp-stepper">
              <button class="btn" aria-label={`Fewer ${b.per}s`} onClick={() => setCount(Math.max(1, count - 1))}>−</button>
              <div style={{ textAlign: 'center' }}>
                <div class="supp-amount-big">{unitWord(count, b.per)}</div>
                <div class="small muted">Usual from this bottle: {unitWord(b.usual, b.per)}</div>
              </div>
              <button class="btn" aria-label={`More ${b.per}s`} onClick={() => setCount(count + 1)}>+</button>
            </div>
            <div class="card" style={{ padding: '4px 12px', background: 'var(--bg)' }}>
              <div class="supp-slot-label" style={{ padding: '8px 0 2px' }}>This counts as</div>
              {splits.map((p) => <div key={p.name} class="bottle-split"><span style={{ fontWeight: keyOf(p.name) === it.key ? 700 : 500 }}>{p.name}</span><b>{fmtAmount(p.amount, p.unit)}</b></div>)}
            </div>
            {mine && <div class={`banner small${bCheck === 'Above' || bCheck === 'Below' ? ' warn' : ''}`}>{it.plan?.dose ? `${it.name} ${fmtAmount(mine.amount, mine.unit)}: ${bCheck ? `${bCheck.toLowerCase()} your plan (${it.plan.dose})` : `plan ${it.plan.dose}`}.` : `${it.name} ${fmtAmount(mine.amount, mine.unit)}.`}</div>}
          </>
        )}
        {!b && <>
        <div class="supp-stepper">
          <button class="btn" aria-label="Less" onClick={() => setAmount(Math.max(step, Math.round((amount - step) * 1000) / 1000))}>−</button>
          <div style={{ textAlign: 'center' }}>
            <div class="supp-amount-big">{fmtAmount(amount, unit)}</div>
            <div class="small muted">{it.pill ? `${pills(amount / it.pill)} of ${fmtAmount(it.pill, unit)}` : `Steps of ${fmtAmount(step, unit)}`}</div>
          </div>
          <button class="btn" aria-label="More" onClick={() => setAmount(Math.round((amount + step) * 1000) / 1000)}>+</button>
        </div>
        {quick.length > 1 && <div class="chips">{quick.map((q) => <button key={q.v} class="chip" aria-pressed={Math.abs(q.v - amount) < 1e-9 ? 'true' : 'false'} onClick={() => setAmount(q.v)}>{q.label}</button>)}</div>}
        <div class={`banner small${check === 'Above' || check === 'Below' ? ' warn' : ''}`}>{planLine}</div>
        <label class="row" style={{ minHeight: '44px', fontSize: '14px' }}>
          <input type="checkbox" checked={makeUsual} onChange={(e) => setMakeUsual((e.target as HTMLInputElement).checked)} style={{ width: '20px', height: '20px' }} />
          Make this my usual amount from now on
        </label>
        </>}
        {date && <label class="field">Time<input type="time" value={at} onInput={(e) => setAt((e.target as HTMLInputElement).value)} /></label>}
        <div class="supp-sheet-actions">
          <button class="btn" onClick={() => { onClose(); if (row.taken) void untake(it, row.xOnly ? null : row.slot); }}>{row.taken ? 'Not taken' : 'Cancel'}</button>
          <button class="btn primary" onClick={save}>Taken</button>
        </div>
      </div>
    </div>
  );
}

// ---------- My supplements ----------

export function SupplementsPage({ sub, rest = [] }: { sub?: string; rest?: string[] }) {
  const { model } = useApp();
  if (!model) return <div class="page"><h1>Supplements</h1><div class="card muted">Your data hasn't loaded yet.</div></div>;
  if (sub === 'bottles') {
    if (rest[0] === 'new') return <NewBottlePage key={rest[1] ?? ''} model={model} forName={rest[1] ? decodeURIComponent(rest[1]) : undefined} />;
    if (rest[0] === 'edit') {
      const b = model.supps.bottles.find((x) => x.id === decodeURIComponent(rest[1] ?? ''));
      if (b) return <NewBottlePage key={b.id} model={model} edit={b} />;
    }
    return <BottlesPage model={model} />;
  }
  // #/supplements/day/<date>: an earlier day.
  if (sub === 'day' && rest[0]) return isIsoDate(rest[0]) && rest[0] < todayIso() ? <SuppPast key={rest[0]} model={model} date={rest[0]} /> : <SuppList model={model} />;
  if (sub) {
    const it = model.supps.items.find((x) => x.key === keyOf(decodeURIComponent(sub)));
    if (it) return <SuppDetail model={model} item={it} />;
  }
  return <SuppList model={model} />;
}

const NEXT: Record<SuppStatus, { to: SuppStatus; label: string }> = {
  taking: { to: 'paused', label: 'Pause' },
  paused: { to: 'taking', label: 'Start taking' },
  needed: { to: 'paused', label: 'Pause' },
};

const Switch = ({ date }: { date: IsoDate }) => <DaySwitch date={date} home="#/supplements" days="#/supplements/day/" />;

/** An earlier day: what was due and taken, to add what's missing or put it right. */
function SuppPast({ model, date }: { model: Model; date: IsoDate }) {
  return (
    <div class="page">
      <div>
        <a class="small" href={`#/today/${date}`}>‹ Everything for this day</a>
        <h1>Supplements</h1>
      </div>
      <Switch date={date} />
      <SuppTodayCard model={model} date={date} />
      <RecentTakesCard model={model} date={date} />
    </div>
  );
}

function SuppList({ model }: { model: Model }) {
  const { saveSuppSettings, toast } = useApp();
  const [tab, setTab] = useState<SuppStatus>('taking');
  const [busy, setBusy] = useState<string>();
  const today = todayIso();
  const items = model.supps.items;
  const count = (s: SuppStatus) => items.filter((i) => i.status === s).length;
  const shown = items.filter((i) => i.status === tab);
  const setStatus = async (it: SuppItem, status: SuppStatus) => {
    setBusy(it.key);
    try {
      await saveSuppSettings([{ name: it.name, status }]);
      toast(`${it.name}: ${STATUS_LABEL[status]}`);
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    setBusy(undefined);
  };
  const notes: Record<SuppStatus, string> = {
    taking: 'Shown on Today when due.',
    needed: 'Never due. Shown as quick chips on Today so you can tick them.',
    paused: 'Not shown on Today. Their history is kept. Tap Start taking to bring one back.',
  };
  return (
    <div class="page">
      <div>
        <a class="small" href="#/today">‹ Today</a>
        <h1>Supplements</h1>
      </div>
      <Switch date={today} />
      <SuppTodayCard model={model} />
      <RecentTakesCard model={model} />
      <a class="card between" href="#/supplements/bottles" style={{ color: 'inherit' }}>
        <span><b>My bottles</b><br /><span class="small muted">{model.supps.bottles.filter((b) => !b.finished).length ? `${model.supps.bottles.filter((b) => !b.finished).length} open. Mixed bottles count each ingredient.` : 'Add a bottle from a photo of its label, mixed ones especially.'}</span></span>
        <span aria-hidden="true">›</span>
      </a>
      <h2 style={{ margin: '8px 0 0', fontSize: '18px' }}>My list</h2>
      <div class="seg wide" role="group" aria-label="Show">
        {(['taking', 'needed', 'paused'] as SuppStatus[]).map((s) => <button key={s} aria-pressed={tab === s ? 'true' : 'false'} onClick={() => setTab(s)}>{STATUS_LABEL[s]} {count(s)}</button>)}
      </div>
      <div class="small muted">{notes[tab]}</div>
      {!model.supps.list.length && <div class="banner small">These start from what you took in the last 30 days. Your first change here creates the Supplement list tab.</div>}
      <div class="card" style={{ padding: '4px 14px' }}>
        {!shown.length && <div class="muted" style={{ padding: '12px 0' }}>None.</div>}
        {shown.map((it) => {
          const n30 = it.takenDays.filter((d) => d > addDays(today, -30)).length;
          const subParts = [ruleLabel(it.rule), it.slots.map((s) => SLOT_LABEL[s]).join(' and '), it.usual != null ? `usual ${fmtAmount(it.usual, it.unit)}` : '', `${n30} of last 30 days`];
          const flag = flagFor(it);
          return (
            <div key={it.key} class="supp-list-row">
              <a href={href(it)} style={{ color: 'inherit', minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{it.name}{!it.plan && <span class="status-pill" style={{ marginLeft: '6px' }}>{it.viaBottle ? `From ${it.viaBottle}` : 'Not on plan'}</span>}</div>
                <div class="small muted">{subParts.filter(Boolean).join(' · ')}</div>
                {flag && <div class="small" style={{ color: 'var(--warn-ink)' }}>{flag}</div>}
              </a>
              <button class={`btn small-btn${tab === 'paused' ? ' soft' : ''}`} disabled={busy === it.key} onClick={() => setStatus(it, NEXT[it.status].to)}>{NEXT[it.status].label}</button>
            </div>
          );
        })}
      </div>
      <div class="small muted">To add a supplement, add a row to <a href={`#/data/t/${encodeURIComponent(model.settings.tabs.plan)}`}>{model.settings.tabs.plan}</a> (Frequency, Supplement, Dose, Timing, and My Dose per Pill if you know it). It shows up here as Taking the next time the app loads. Adding a column for it in Tracking is optional: ticks are kept in the Supplement log either way.</div>
    </div>
  );
}

/** A short note when your usual amount sits outside the plan, or the plan has no dose. */
function flagFor(it: SuppItem): string {
  if (!it.plan) return '';
  if (!it.plan.dose) return 'No dose on the plan';
  const c = vsPlan(it.usual, it.unit, it.range);
  if (c === 'Above' || c === 'Below') return `Usual ${fmtAmount(it.usual, it.unit)} is ${c.toLowerCase()} the plan's ${it.plan.dose}`;
  return '';
}

// ---------- one supplement ----------

function SuppDetail({ model, item: it }: { model: Model; item: SuppItem }) {
  const { saveSuppSettings, toast } = useApp();
  const today = todayIso();
  const [usual, setUsual] = useState<number | null>(it.usual);
  const [unit, setUnit] = useState(it.unit);
  const [pill, setPill] = useState<string>(it.pill != null ? String(it.pill) : '');
  const [busy, setBusy] = useState(false);
  const step = amountStep({ pill: Number(pill) || null, unit, usual });
  const stats = suppStats(it, model.supps.log, today, 30);
  const due = dueOn(it, today);
  const dirty = usual !== it.usual || unit !== it.unit || (Number(pill) || null) !== it.pill;
  const recent = model.supps.log.filter((t) => keyOf(t.name) === it.key).slice(-8).reverse();
  const pairs = Object.entries(it.plan?.pairs ?? {});
  const check = vsPlan(usual, unit, it.range);

  const save = async (c: Parameters<typeof saveSuppSettings>[0][number]) => {
    setBusy(true);
    try { await saveSuppSettings([c]); toast(`Saved ${it.name}`); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <div class="page">
      <div>
        <a class="small" href="#/supplements">‹ My supplements</a>
        <h1>{it.name}</h1>
        <div class="small muted">{it.plan ? `${it.plan.frequency || 'No frequency'} · ${it.plan.timing || 'no timing'} on your plan` : 'Not on your plan'}</div>
      </div>

      <div class="seg wide" role="group" aria-label="Status">
        {(['taking', 'needed', 'paused'] as SuppStatus[]).map((s) => <button key={s} disabled={busy} aria-pressed={it.status === s ? 'true' : 'false'} onClick={() => it.status !== s && save({ name: it.name, status: s })}>{STATUS_LABEL[s]}</button>)}
      </div>

      <div class="card stack">
        <h2 style={{ margin: 0, fontSize: '16px' }}>My usual amount</h2>
        <div class="supp-stepper">
          <button class="btn" aria-label="Less" onClick={() => setUsual(Math.max(step, Math.round(((usual ?? step) - step) * 1000) / 1000))}>−</button>
          <div style={{ textAlign: 'center' }}>
            <div class="supp-amount-big">{fmtAmount(usual, unit)}</div>
            {Number(pill) > 0 && usual != null && <div class="small muted">{pills(usual / Number(pill))} of {fmtAmount(Number(pill), unit)}</div>}
          </div>
          <button class="btn" aria-label="More" onClick={() => setUsual(Math.round(((usual ?? 0) + step) * 1000) / 1000)}>+</button>
        </div>
        <div class="row" style={{ flexWrap: 'wrap' }}>
          <label class="small" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>Unit
            <select value={unit} onChange={(e) => setUnit((e.target as HTMLSelectElement).value)} style={{ minHeight: '40px' }}>
              {['mg', 'g', 'mcg', 'IU', 'billion CFU', 'capsule', 'tablet', 'serve', ...(['mg', 'g', 'mcg', 'IU', 'billion CFU', 'capsule', 'tablet', 'serve'].includes(unit) ? [] : [unit])].map((u) => <option key={u} value={u}>{u || '(none)'}</option>)}
            </select>
          </label>
          <label class="small" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>Pill size ({unit || 'unit'})
            <input inputMode="decimal" value={pill} onInput={(e) => setPill((e.target as HTMLInputElement).value)} placeholder="optional" style={{ minHeight: '40px', width: '110px' }} />
          </label>
        </div>
        {it.plan?.dose && <div class={`banner small${check === 'Above' || check === 'Below' ? ' warn' : ''}`}>Plan: {it.plan.dose}{it.plan.pill ? ` · your pill on the plan: ${it.plan.pill}` : ''}.{check ? ` Usual is ${check.toLowerCase()} the plan.` : ''}</div>}
        <button class="btn primary" disabled={!dirty || busy} onClick={() => save({ name: it.name, usual, unit, pill: Number(pill) || null })}>Save usual amount</button>
        <div class="small muted">Days already logged keep their amount. Days with only an x in Tracking count as your usual amount.</div>
      </div>

      {(() => {
        const mine = model.supps.bottles.filter((b) => forNames(b).some((n) => keyOf(n) === it.key) || b.ings.some((g) => keyOf(g.countsAs) === it.key));
        return (
          <div class="card stack">
            <h2 style={{ margin: 0, fontSize: '16px' }}>Bottles</h2>
            {!mine.length && <div class="small muted">None yet. Add one when you open a new bottle; a mixed one logs each of its ingredients too.</div>}
            {mine.map((b) => {
              const g = b.ings.find((x) => keyOf(x.countsAs) === it.key);
              return <div key={b.id} class="small"><b>{b.name}</b>{b.finished ? ' (finished)' : ''} · {g ? `${fmtAmount(g.amount, g.unit)} per ${b.per}` : ''}{!forNames(b).some((n) => keyOf(n) === it.key) ? ` · ticked as ${forNames(b).join(', ')}` : countsForSeveral(b) ? ` · also counts for ${forNames(b).filter((n) => keyOf(n) !== it.key).join(', ')}` : ''}</div>;
            })}
            <a class="btn small-btn" href={`#/supplements/bottles/new/${encodeURIComponent(it.name)}`}>New bottle</a>
          </div>
        );
      })()}

      <div class="card stack">
        <h2 style={{ margin: 0, fontSize: '16px' }}>How often</h2>
        <div><b>{ruleLabel(it.rule)}</b>{it.plan?.cycle && !/^daily$/i.test(it.plan.cycle) ? <span class="muted"> · plan cycle: {it.plan.cycle}</span> : null}</div>
        <div class="small muted">
          {due.state === 'due' ? 'Due today.' : due.state === 'later' ? `Next due ${due.next ? dayShort(due.next) : ''}.` : due.state === 'asNeeded' ? 'As needed: never due.' : 'Paused: not shown on Today.'}
          {' '}Slot: {it.slots.map((s) => SLOT_LABEL[s]).join(' and ')}{it.withFood ? ', with food' : ''}. Change how often or when in the {model.settings.tabs.plan} tab.
        </div>
      </div>

      {it.plan && (
        <div class="card stack">
          <h2 style={{ margin: 0, fontSize: '16px' }}>From your plan</h2>
          <dl class="supp-dl">
            {it.plan.goals.length > 0 && <><dt>Goal</dt><dd>{it.plan.goals.join(', ')}</dd></>}
            {it.plan.benefit && <><dt>Main benefit</dt><dd>{it.plan.benefit}</dd></>}
            {it.plan.trouble && <><dt>Signs of trouble</dt><dd>{it.plan.trouble}</dd></>}
            {it.plan.food && <><dt>Food instead</dt><dd>{it.plan.food}</dd></>}
          </dl>
          {pairs.length > 0 && (
            <>
              <div class="small" style={{ fontWeight: 600 }}>With other supplements</div>
              <div class="chips">{pairs.map(([o, m]) => <span key={o} class={`status-pill ${m === 'S' ? 'good' : 'bad'}`}>{o} · {m === 'S' ? 'works together' : m === '!' ? 'warning' : 'works against'}</span>)}</div>
            </>
          )}
        </div>
      )}

      <div class="card stack">
        <h2 style={{ margin: 0, fontSize: '16px' }}>Taken</h2>
        <div class="tiles">
          <Tile label="Last 30 days" value={`${stats.taken} days`} sub={stats.planned != null ? `${stats.planned} planned` : 'As needed'} />
          <Tile label="Average logged" value={stats.avg != null ? fmtAmount(Math.round(stats.avg * 100) / 100, it.unit) : '–'} sub={`${stats.logged} logged ${stats.logged === 1 ? 'day' : 'days'}`} />
        </div>
        {recent.length > 0 && (
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Day</th><th>Slot</th><th class="num">Amount</th><th>vs plan</th></tr></thead>
              <tbody>{recent.map((t) => <tr key={`${t.date}${t.slot}${t.row}`}><td>{formatShort(t.date)}{t.time ? ` ${t.time}` : ''}</td><td>{t.slot}</td><td class="num">{fmtAmount(t.amount, t.unit)}</td><td>{t.vsPlan}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
