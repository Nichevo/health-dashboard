import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import type { Drink } from '../data/food';
import { caffeineOf, kindOf, sizesFor, suggestDrinks, groupOfDrink, keyOf, paceShare, stdDrinksOf, balanceOf, type DrinkGroup, type NewDrink } from '../data/drinks';
import { dayDrinks } from '../calc/drinks';

// Logging drinks in the app: one-tap buttons, any other drink, today's list
// (tap to change or remove), the goal and caffeine. Rows go to the drinks tab.

const DOT: Record<DrinkGroup, string> = { Water: 'var(--accent)', Coffee: 'var(--goal)', Tea: 'var(--accent-faint)', Alcohol: 'var(--sleep)', Other: 'var(--muted)' };

export const Dot = ({ name }: { name: string }) => <span aria-hidden="true" style={{ width: '10px', height: '10px', borderRadius: '5px', flex: 'none', background: DOT[groupOfDrink(name)] }} />;

export const litres = (ml: number) => (ml >= 1000 ? `${(ml / 1000).toFixed(1)} L` : `${Math.round(ml)} ml`);

const pad = (n: number) => String(n).padStart(2, '0');
const nowTime = (minusMin = 0) => {
  const d = new Date(Date.now() - minusMin * 60_000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const asNew = (d: Drink): NewDrink => ({ date: d.date, time: d.time ?? '', name: d.name, ml: d.ml });

/** Drinks you've had in the last 60 days, most used first (at most 6), as the phone app shows them. */
function yourDrinks(model: Model): string[] {
  const count = new Map<string, { name: string; n: number }>();
  const today = todayIso();
  const from = addDays(today, -60);
  for (const d of model.food.drinks) {
    if (d.date < from || d.date > today || !d.name) continue;
    const k = keyOf(d.name);
    count.set(k, { name: kindOf(d.name)?.name ?? d.name, n: (count.get(k)?.n ?? 0) + 1 });
  }
  const used = [...count.values()].sort((a, b) => b.n - a.n).map((x) => x.name).slice(0, 6);
  return used.length ? used : ['Water', 'Coffee', 'Tea'];
}

/** Where a drink's size starts: your one-tap size for it, else the usual one. */
function startSize(name: string, buttons: { name: string; ml: number }[]): number {
  const { sizes, start } = sizesFor(name);
  const tap = buttons.find((b) => keyOf(b.name) === keyOf(name))?.ml;
  return sizes.find((x) => x.ml === tap)?.ml ?? sizes[start].ml;
}

export function DrinkForm({ model, start, date, onDone, title }: { model: Model; start?: Drink; date?: string; onDone: () => void; title: string }) {
  const { drink, saveSettings, toast } = useApp();
  const rules = model.settings.drinks;
  const mine = yourDrinks(model);
  if (start && !mine.some((n) => keyOf(n) === keyOf(start.name))) mine.push(start.name);
  const [name, setName] = useState(start?.name ?? mine[0]);
  const [custom, setCustom] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [ml, setMl] = useState(String(start?.ml ?? startSize(mine[0], rules.buttons)));
  const choose = (n: string) => {
    if (keyOf(n) !== keyOf(name)) setMl(String(startSize(n, rules.buttons)));
    setName(n);
  };
  const typeDrink = (v: string) => {
    setCustom(v);
    const t = v.trim();
    if (!t) return choose(mine[0]);
    const best = suggestDrinks(t, mine).find((n) => keyOf(n).startsWith(keyOf(t))) ?? null;
    setPicked(best);
    choose(best ?? t);
  };
  const suggestions = custom.trim() ? suggestDrinks(custom, mine) : [];
  const { sizes } = sizesFor(name);
  const [time, setTime] = useState(start?.time ?? (date ? '12:00' : nowTime()));
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const real = name.trim().replace(/^./, (c) => c.toUpperCase());
  const vol = Number(ml);
  const okVol = Number.isFinite(vol) && vol > 0 && vol <= 3000;
  const caf = okVol ? caffeineOf(real, vol, rules) : 0;
  const alc = okVol ? stdDrinksOf(real, vol, rules) : 0;
  const bal = okVol ? balanceOf(real, vol) : 0;
  const save = async () => {
    if (!okVol || !/^\d{1,2}:\d{2}$/.test(time)) return toast('Check the size and time.');
    setBusy(true);
    try {
      const d: NewDrink = { date: start?.date ?? date ?? todayIso(), time: time.padStart(5, '0'), name: real, ml: Math.round(vol) };
      await drink(start ? { kind: 'edit', old: asNew(start), drink: d } : { kind: 'add', drink: d });
      if (keep && !rules.buttons.some((b) => keyOf(b.name) === keyOf(real) && b.ml === d.ml)) {
        const list = [...rules.buttons.map((b) => `${b.name} ${b.ml}`), `${real} ${d.ml}`].slice(-6);
        await saveSettings({ drink_buttons: list.join(', ') });
      }
      toast(start ? 'Drink changed' : `Added ${real} ${d.ml} ml`);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!start) return;
    setBusy(true);
    try {
      await drink({ kind: 'remove', drink: asNew(start) });
      toast(`Removed ${start.name} ${start.ml} ml`);
      onDone();
    } finally {
      setBusy(false);
    }
  };
  const when = [['Now', 0], ['30 min ago', 30], ['1 h ago', 60]] as const;
  return (
    <div class="stack" style={{ gap: '12px', borderTop: '1px solid var(--line)', paddingTop: '12px' }}>
      <div class="between"><b>{title}</b><button type="button" class="btn small-btn soft" onClick={onDone}>Close</button></div>
      <div class="stack" style={{ gap: '6px' }}>
        <div class="section-label">Your drinks</div>
        <div class="chips">
          {mine.map((n) => <button key={n} type="button" class="chip" aria-pressed={!custom.trim() && keyOf(n) === keyOf(name) ? 'true' : 'false'} onClick={() => { setCustom(''); setPicked(null); choose(n); }}>{n}</button>)}
        </div>
        <label class="field">Something else<input type="text" value={custom} placeholder="Type a drink" onInput={(e) => typeDrink((e.target as HTMLInputElement).value)} /></label>
        {suggestions.length > 0 || custom.trim() ? (
          <div class="chips">
            {suggestions.map((n) => <button key={n} type="button" class="chip" aria-pressed={picked && keyOf(picked) === keyOf(n) ? 'true' : 'false'} onClick={() => { setPicked(n); choose(n); }}>{n}</button>)}
            {!suggestions.some((n) => keyOf(n) === keyOf(custom)) && <button type="button" class="chip" aria-pressed={picked ? 'false' : 'true'} onClick={() => { setPicked(null); choose(custom.trim()); }}>Use "{custom.trim()}"</button>}
          </div>
        ) : null}
      </div>
      <div class="stack" style={{ gap: '6px' }}>
        <div class="section-label">How much (ml)</div>
        <div class="chips">
          {sizes.map((x) => <button key={x.ml} type="button" class="chip" aria-pressed={String(x.ml) === ml ? 'true' : 'false'} onClick={() => setMl(String(x.ml))}>{x.label}</button>)}
          <input type="text" inputMode="numeric" aria-label="Millilitres" value={ml} onInput={(e) => setMl((e.target as HTMLInputElement).value)} style={{ width: '80px', minHeight: '40px' }} />
        </div>
      </div>
      <div class="stack" style={{ gap: '6px' }}>
        <div class="section-label">When</div>
        <div class="chips">
          {!start && !date && when.map(([label, m]) => <button key={label} type="button" class="chip" aria-pressed={time === nowTime(m) ? 'true' : 'false'} onClick={() => setTime(nowTime(m))}>{label}</button>)}
          <input type="time" aria-label="Time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} style={{ minHeight: '40px' }} />
        </div>
      </div>
      <div class="small" style={{ background: 'var(--bg)', borderRadius: '10px', padding: '10px 12px' }}>
        <b>{real}, {okVol ? `${Math.round(vol)} ml` : '–'}, at {time}</b>
        <div class="muted">Counts as {bal} ml of water{caf ? ` · caffeine about ${caf} mg` : ''}{alc ? ` · ${alc} standard ${alc === 1 ? 'drink' : 'drinks'}` : ''}</div>
      </div>
      {!start && (
        <label class="row" style={{ alignItems: 'center', gap: '10px', minHeight: '44px' }}>
          <input type="checkbox" checked={keep} onChange={(e) => setKeep((e.target as HTMLInputElement).checked)} style={{ width: '22px', height: '22px' }} />
          Also make this a quick button
        </label>
      )}
      <div class={start ? 'grid2' : ''}>
        {start && <button type="button" class="btn" disabled={busy} onClick={remove}>Remove</button>}
        <button type="button" class="btn primary block" disabled={busy} onClick={save}>{busy ? 'Saving…' : start ? 'Save' : 'Add'}</button>
      </div>
    </div>
  );
}

/** The drinks card on Track: buttons, goal pace, caffeine and today's list. */
export function DrinksCard({ model }: { model: Model }) {
  const { drink, toast } = useApp();
  const today = todayIso();
  const rules = model.settings.drinks;
  const day = dayDrinks(model, today);
  // A drink is known by what it says, not by the object: a refresh makes new objects.
  const [open, setOpen] = useState<string | null>(null);
  const [undo, setUndo] = useState<NewDrink | null>(null);
  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(id);
  }, [undo]);
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const pace = paceShare(nowMin);
  const share = Math.min(1, day.total / day.goal);
  const behind = Math.round(pace * day.goal - day.total);
  const add = async (name: string, ml: number) => {
    const d: NewDrink = { date: today, time: nowTime(), name, ml };
    try {
      await drink({ kind: 'add', drink: d });
      setUndo(d);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };
  const doUndo = async () => {
    if (!undo) return;
    const d = undo;
    setUndo(null);
    await drink({ kind: 'remove', drink: d }).catch(() => toast('Could not undo'));
  };
  const seen = new Map<string, number>();
  const list = day.list.map((d) => {
    const says = `${d.time}|${d.name}|${d.ml}`;
    const n = (seen.get(says) ?? 0) + 1;
    seen.set(says, n);
    return { d, id: `${says}|${n}` };
  }).reverse();
  return (
    <div class="card stack" style={{ gap: '10px' }} id="drinks">
      <div class="between" style={{ alignItems: 'baseline' }}>
        <b>Drinks</b>
        <span class="small muted"><b style={{ color: 'var(--ink)', fontSize: '17px' }}>{(day.total / 1000).toFixed(1)} L</b> of {(day.goal / 1000).toFixed(1)} L</span>
      </div>
      <div style={{ position: 'relative', height: '12px', background: 'var(--grid)', borderRadius: '6px' }} role="img" aria-label={`${Math.round(share * 100)}% of your goal`}>
        <div style={{ position: 'absolute', left: 0, top: 0, height: '12px', borderRadius: '6px', background: 'var(--accent)', width: `${share * 100}%` }} />
        {pace > 0 && pace < 1 && <div style={{ position: 'absolute', left: `${pace * 100}%`, top: '-4px', width: '2px', height: '20px', background: 'var(--ink)' }} />}
      </div>
      <div class="small" style={{ fontWeight: 600, color: day.total >= day.goal ? 'var(--good)' : behind > 150 ? 'var(--bad)' : 'var(--good)' }}>
        {day.total >= day.goal ? 'Goal reached' : behind > 150 ? `About ${litres(behind)} behind where you'd usually be by now` : 'On pace'}
        <span class="muted" style={{ fontWeight: 400 }}> · the line is where you'd be by now on an even day (07:00 to 21:00)</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, rules.buttons.length || 1)}, minmax(0, 1fr))`, gap: '8px' }}>
        {rules.buttons.map((b) => (
          <button key={`${b.name}${b.ml}`} type="button" class="btn" aria-label={`Add ${b.name.toLowerCase()} ${b.ml} ml`} onClick={() => add(b.name, b.ml)}
            style={{ minHeight: '72px', flexDirection: 'column', gap: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Dot name={b.name} />
            <span style={{ fontWeight: 600 }}>{b.label}</span>
            <span class="small muted">{b.ml} ml</span>
          </button>
        ))}
      </div>
      {open === 'add'
        ? <DrinkForm model={model} title="Add a drink" onDone={() => setOpen(null)} />
        : <button type="button" class="btn block" style={{ borderStyle: 'dashed', minHeight: '44px', fontSize: '14px' }} onClick={() => setOpen('add')}>+ Other drink or size</button>}
      {undo && (
        <div class="between" role="status" style={{ background: 'var(--ink)', color: 'var(--bg)', borderRadius: '10px', padding: '6px 6px 6px 12px' }}>
          <span class="small">Added {undo.name} {undo.ml} ml</span>
          <button type="button" class="btn small-btn" onClick={doUndo}>Undo</button>
        </div>
      )}
      {(day.caffeine > 0 || day.alcohol > 0) && (
        <div class="small" style={{ background: 'var(--warn-bg)', color: 'var(--warn-ink)', borderRadius: '10px', padding: '8px 12px', lineHeight: 1.45 }}>
          {day.caffeine > 0 && <>Caffeine <b>{Math.round(day.caffeine / 10) * 10} mg</b> today{day.atBed > 0 ? <>, about <b>{Math.round(day.atBed / 10) * 10} mg</b> still active at bedtime ({rules.bedtime})</> : ''}.</>}
          {day.alcohol > 0 && <> Alcohol <b>{day.alcohol} standard {day.alcohol === 1 ? 'drink' : 'drinks'}</b>.</>}
        </div>
      )}
      {list.length > 0 && (
        <div>
          <div class="between small muted" style={{ fontWeight: 600, paddingBottom: '4px' }}><span>Today</span><span>tap one to change or remove it</span></div>
          <ul class="plain">
            {list.map(({ d, id }) => (
              <li key={id} style={{ borderTop: '1px solid var(--grid)' }}>
                {open !== id && (
                  <button type="button" onClick={() => setOpen(id)} style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', width: '100%', minHeight: '40px', fontSize: '14px' }}>
                    <span class="muted" style={{ width: '44px', fontVariantNumeric: 'tabular-nums' }}>{d.time ?? '–'}</span>
                    <Dot name={d.name} />
                    <span style={{ flex: 1 }}>{d.name}{d.row === 0 ? <span class="small muted"> · saving</span> : ''}</span>
                    <b style={{ fontVariantNumeric: 'tabular-nums' }}>{d.ml} ml</b>
                  </button>
                )}
                {open === id && <DrinkForm model={model} start={d} title={`${d.name} at ${d.time ?? ''}`} onDone={() => setOpen(null)} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One-tap "+ Water" for Today and the side menu: the first water button. */
export function quickWater(model: Model, app: Pick<ReturnType<typeof useApp>, 'drink' | 'toast'>) {
  const b = model.settings.drinks.buttons.find((x) => keyOf(x.name) === 'water') ?? { name: 'Water', ml: 300, label: 'Water' };
  const add = async () => {
    try {
      await app.drink({ kind: 'add', drink: { date: todayIso(), time: nowTime(), name: b.name, ml: b.ml } });
      app.toast(`Added ${b.name.toLowerCase()} ${b.ml} ml`);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : String(e));
    }
  };
  return { button: b, add };
}
