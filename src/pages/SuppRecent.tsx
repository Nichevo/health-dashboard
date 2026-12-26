import { useState } from 'preact/hooks';
import { useApp } from '../state';
import type { Model, SuppOp } from '../data/store';
import { addDays, todayIso, type IsoDate } from '../data/dates';
import { fmtAmount, vsPlan, type SuppTake } from '../data/supplements';
import { splitTake, unitWord } from '../data/bottles';
import { SLOT_LABEL, SLOT_ORDER, amountStep, keyOf } from '../calc/supplements';
import { recentTakes, type RecentTake } from '../calc/suppRecent';

// "Last 2 days" on the Supplements page: every take from today and yesterday
// with its time, so a wrong one can be fixed (date, time, amount, slot) or
// deleted. A bottle tick is one line and is changed as a whole.

const SHOWN = 8;
const dayLabel = (d: IsoDate, today: IsoDate) => {
  const s = new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
  return d === today ? `Today, ${s}` : d === addDays(today, -1) ? `Yesterday, ${s}` : s;
};
const strip = ({ row: _row, ...t }: SuppTake): Omit<SuppTake, 'row'> => t;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function summary(g: RecentTake): string {
  if (!g.bottle) return '';
  const parts = g.rows.map((r) => (r.amount != null ? `${r.name} ${fmtAmount(r.amount, r.unit)}` : r.name));
  return parts.length > 3 ? `${parts.slice(0, 2).join(', ')} + ${parts.length - 2} more` : parts.join(', ');
}

/** Today and yesterday, or just one earlier day. */
export function RecentTakesCard({ model, date }: { model: Model; date?: IsoDate }) {
  const today = todayIso();
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<RecentTake | null>(null);
  const groups = recentTakes(model.supps.log, date ? [date] : [today, addDays(today, -1)]);
  if (!groups.length) return null;
  const shown = all ? groups : groups.slice(0, SHOWN);
  const days = [...new Set(shown.map((g) => g.date))];
  const per = (g: RecentTake) => model.supps.bottles.find((b) => keyOf(b.name) === keyOf(g.bottle))?.per ?? 'pill';
  return (
    <>
      <h2 style={{ margin: '8px 0 0', fontSize: '18px' }}>{date ? 'Logged that day' : 'Last 2 days'}</h2>
      <div class="small muted">Tap one to fix the time, amount or slot, or to delete it.</div>
      <div class="card" style={{ padding: '4px 14px' }}>
        {days.map((d) => (
          <div key={d}>
            <div class="supp-slot-label" style={{ padding: '10px 0 2px' }}>{dayLabel(d, today)}</div>
            {shown.filter((g) => g.date === d).map((g, i) => (
              <button key={`${g.time}${g.title}${i}`} type="button" class="recent-take" onClick={() => setEdit(g)}>
                <span class="recent-time">{g.time || '--:--'}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ fontWeight: 600 }}>{g.title}</span>
                  <span class="small muted"> · {g.bottle ? unitWord(g.pills ?? 1, per(g)) : g.rows[0].amount != null ? fmtAmount(g.rows[0].amount, g.rows[0].unit) : 'ticked'}</span>
                  {g.twice && <span class="status-pill warn" style={{ marginLeft: '6px' }}>logged twice</span>}
                  {g.alsoBottle && <span class="status-pill warn" style={{ marginLeft: '6px' }}>also from a bottle</span>}
                  <span class="small muted" style={{ display: 'block' }}>{[g.slot, summary(g)].filter(Boolean).join(' · ')}</span>
                </span>
                <span aria-hidden="true" class="muted">›</span>
              </button>
            ))}
          </div>
        ))}
        {groups.length > SHOWN && <button type="button" class="btn small-btn" style={{ margin: '8px 0' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${groups.length - SHOWN} more`}</button>}
      </div>
      {edit && <EditTake model={model} g={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

export function EditTake({ model, g, onClose }: { model: Model; g: RecentTake; onClose: () => void }) {
  const { supp, toast } = useApp();
  const today = todayIso();
  const items = model.supps.items;
  const find = (name: string) => items.find((i) => i.key === keyOf(name));
  const found = g.bottle ? model.supps.bottles.find((b) => keyOf(b.name) === keyOf(g.bottle)) : undefined;
  const bottle = found && found.ings.length ? found : null;
  const first = g.rows[0];
  const it = find(first.name);
  const [date, setDate] = useState<IsoDate>(g.date);
  const [time, setTime] = useState(g.time);
  const [slot, setSlot] = useState(g.slot);
  const [count, setCount] = useState<number>(g.pills ?? 1);
  const [amount, setAmount] = useState<number | null>(first.amount);
  const [busy, setBusy] = useState(false);
  const slots = [...new Set([...SLOT_ORDER.map((s) => SLOT_LABEL[s]), g.slot].filter(Boolean))];
  const dates = [today, addDays(today, -1), addDays(today, -2)];
  if (!dates.includes(g.date)) dates.push(g.date);
  const step = it ? amountStep(it) : 1;
  const unit = first.unit;

  const newTakes = (): Omit<SuppTake, 'row'>[] => {
    const base = { date, time, slot, source: 'App' };
    if (g.bottle) {
      if (bottle) {
        return splitTake(bottle, count, (n) => find(n)?.unit ?? '').map((p) => {
          const item = find(p.name);
          const old = g.rows.find((r) => keyOf(r.name) === keyOf(p.name));
          return { ...base, name: old?.name ?? item?.name ?? p.name, amount: p.amount, unit: p.unit, pills: count, vsPlan: item ? vsPlan(p.amount, p.unit, item.range) : '', note: old?.note ?? '', bottle: g.bottle };
        });
      }
      // The bottle is gone from the bottles tab: scale what was logged.
      const k = count / (g.pills || 1);
      return g.rows.map((r) => {
        const a = r.amount != null ? Math.round(r.amount * k * 1000) / 1000 : null;
        const item = find(r.name);
        return { ...strip(r), ...base, amount: a, pills: count, vsPlan: item ? vsPlan(a, r.unit, item.range) : r.vsPlan };
      });
    }
    return [{ ...strip(first), ...base, amount, pills: it?.pill && amount != null ? Math.round((amount / it.pill) * 100) / 100 : first.pills, vsPlan: it && amount != null ? vsPlan(amount, unit, it.range) : first.vsPlan }];
  };

  /** Tracking x: off on the old day for anything with no other take left there; on for the new day. */
  const xMarks = (takes: Omit<SuppTake, 'row'>[]) => {
    const marks: { column: string; on: boolean; date: IsoDate }[] = [];
    const mine = new Set(g.rows);
    const moved = takes.length === 0 || date !== g.date;
    if (moved) {
      for (const r of g.rows) {
        const col = find(r.name)?.column?.name;
        if (!col || marks.some((m) => m.column === col && !m.on)) continue;
        const left = model.supps.log.some((t) => t.date === g.date && !mine.has(t) && find(t.name)?.column?.name === col);
        if (!left && model.byDate.get(g.date)?.supps[col]) marks.push({ column: col, on: false, date: g.date });
      }
    }
    for (const t of takes) {
      const col = find(t.name)?.column?.name;
      if (col && !model.byDate.get(t.date)?.supps[col] && !marks.some((m) => m.column === col && m.on)) marks.push({ column: col, on: true, date: t.date });
    }
    return marks;
  };

  const send = async (takes: Omit<SuppTake, 'row'>[]) => {
    setBusy(true);
    const op: SuppOp = { kind: 'edit', id: newId(), date, old: g.rows.map(strip), takes };
    onClose();
    try {
      await supp(op, xMarks(takes));
      toast(takes.length ? `${g.title}: fixed` : `${g.title}: deleted`);
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  const timeOk = /^\d{1,2}:\d{2}$/.test(time);
  const per = found?.per ?? 'pill';

  return (
    <div class="supp-sheet" role="dialog" aria-modal="true" aria-label={`Fix ${g.title}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="supp-sheet-body stack">
        <div>
          <div style={{ fontSize: '18px', fontWeight: 700 }}>{g.title}</div>
          <div class="small muted">Logged {dayLabel(g.date, today)} at {g.time || 'no time'}{g.bottle ? ` · ${g.rows.map((r) => r.name).join(', ')}` : ''}</div>
        </div>
        <div class="row" style={{ gap: '10px' }}>
          <label class="field" style={{ flex: 1 }}>Date
            <select value={date} onChange={(e) => setDate((e.target as HTMLSelectElement).value as IsoDate)}>
              {dates.map((d) => <option key={d} value={d}>{dayLabel(d, today)}</option>)}
            </select>
          </label>
          <label class="field" style={{ flex: 1 }}>Time taken
            <input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
          </label>
        </div>
        {g.bottle ? (
          <div class="supp-stepper">
            <button class="btn" type="button" aria-label="Fewer" onClick={() => setCount(Math.max(1, count - 1))}>−</button>
            <div style={{ textAlign: 'center' }}><div class="supp-amount-big">{unitWord(count, per)}</div><div class="small muted">{bottle ? 'Each ingredient is worked out again' : 'Amounts scale with the count'}</div></div>
            <button class="btn" type="button" aria-label="More" onClick={() => setCount(count + 1)}>+</button>
          </div>
        ) : amount != null ? (
          <div class="supp-stepper">
            <button class="btn" type="button" aria-label="Less" onClick={() => setAmount(Math.max(step, Math.round((amount - step) * 1000) / 1000))}>−</button>
            <div style={{ textAlign: 'center' }}><div class="supp-amount-big">{fmtAmount(amount, unit)}</div>{it?.usual != null && <div class="small muted">Usual {fmtAmount(it.usual, it.unit)}</div>}</div>
            <button class="btn" type="button" aria-label="More" onClick={() => setAmount(Math.round((amount + step) * 1000) / 1000)}>+</button>
          </div>
        ) : null}
        <label class="field">Slot
          <select value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value)}>
            {slots.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div class="small muted">Deleting also clears the Tracking x for a supplement with no other take that day.</div>
        <div class="supp-sheet-actions">
          <button class="btn danger" type="button" disabled={busy} onClick={() => send([])}>Delete</button>
          <button class="btn primary" type="button" disabled={busy || !timeOk} onClick={() => send(newTakes())}>Save</button>
        </div>
      </div>
    </div>
  );
}
