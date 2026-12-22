import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { nowSerial, runningFast, timeOf } from '../data/fasts';
import type { Model } from '../data/store';
import type { Part } from '../data/checkins';
import { strengthLevels } from '../calc/exerciseModel';
import { BUILT_IN } from '../calc/exercises';
import { CheckInForm } from './CheckIn';
import { keyOf } from '../data/drinks';

/**
 * Marks a shortcut as done in the address, so opening the page again (the
 * phone restoring the app, an update, coming back from a login) can't add the
 * drink or end the fast a second time.
 */
const shortcutDone = () => history.replaceState(history.state, '', '#/quick/done');

/** Adds your usual glass of water or coffee straight away, with an Undo. */
function QuickDrink({ model, name }: { model: Model; name: string }) {
  const { drink, toast } = useApp();
  const b = model.settings.drinks.buttons.find((x) => keyOf(x.name) === keyOf(name)) ?? { name, ml: name === 'Coffee' ? 500 : 300 };
  const [state, setState] = useState<'saving' | 'done' | 'undone'>('saving');
  const sent = useRef<{ date: string; time: string; name: string; ml: number } | null>(null);
  useEffect(() => {
    if (sent.current) return;
    const d = new Date();
    const one = { date: todayIso(), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, name: b.name, ml: b.ml };
    sent.current = one;
    shortcutDone();
    drink({ kind: 'add', drink: one }).then(() => setState('done')).catch((e) => toast(e instanceof Error ? e.message : String(e)));
  }, []);
  const undo = async () => {
    if (!sent.current) return;
    await drink({ kind: 'remove', drink: sent.current });
    setState('undone');
  };
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <div style={{ fontSize: '22px', fontWeight: 700 }}>{b.name}, {b.ml} ml</div>
      {state === 'saving' && <div class="muted">Saving…</div>}
      {state === 'done' && <><div class="good" style={{ fontWeight: 600 }}>Added at {sent.current?.time}.</div><div class="grid2"><button class="btn" type="button" onClick={undo}>Undo</button><a class="btn primary" href="#/track">Open Track</a></div></>}
      {state === 'undone' && <><div class="muted">Taken off again.</div><a class="btn block" href="#/today">Go to Today</a></>}
    </div>
  );
}

// Quick add, opened from the home-screen shortcuts (long-press the app icon):
// #/quick/fast-start, #/quick/fast-end, #/quick/strength, #/quick/meal, #/quick/checkin[/part],
// #/quick/water, #/quick/coffee.

const WAIT_S = 4;

const isPart = (p?: string): p is Part => p === 'morning' || p === 'mid_morning' || p === 'midday' || p === 'evening';

/** Start or end a fast after a short countdown, so a mistaken tap can be cancelled. */
function QuickFast({ model, end }: { model: Model; end: boolean }) {
  const { fastOp, toast } = useApp();
  const run = runningFast(model.fasts);
  const [left, setLeft] = useState(WAIT_S);
  const [state, setState] = useState<'wait' | 'saving' | 'done' | 'cancelled'>('wait');
  const at = useRef(nowSerial());
  // Only before saving: afterwards the fast has started or ended because of this.
  const nothing = state === 'wait' && (end ? !run : !!run);
  useEffect(() => {
    if (state !== 'wait' || nothing) return;
    if (left <= 0) {
      setState('saving');
      shortcutDone();
      const op = end && run
        ? { kind: 'end' as const, start: run.start, end: at.current, brokeWith: 'Food', note: '', target: run.target }
        : { kind: 'start' as const, start: at.current, target: null };
      fastOp(op).then(() => setState('done')).catch((e) => { toast(e instanceof Error ? e.message : String(e)); setState('cancelled'); });
      return;
    }
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [left, state, nothing]);
  if (nothing) {
    return <div class="card stack"><b>{end ? 'No fast is running.' : 'A fast is already running.'}</b><a class="btn primary block" href="#/fast">Open Fast</a></div>;
  }
  const hours = end && run ? (at.current - run.start) * 24 : null;
  const title = end ? `End fast at ${timeOf(at.current)}` : `Start fast at ${timeOf(at.current)}`;
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <div style={{ fontSize: '22px', fontWeight: 700 }}>{title}</div>
      {hours != null && <div class="muted">{Math.floor(Math.round(hours * 60) / 60)} h {String(Math.round(hours * 60) % 60).padStart(2, '0')} m fasted</div>}
      {state === 'wait' && (
        <>
          <div class="muted">Saving in {left}…</div>
          <div class="grid2">
            <button class="btn" type="button" onClick={() => setState('cancelled')}>Cancel</button>
            <button class="btn primary" type="button" onClick={() => setLeft(0)}>Save now</button>
          </div>
        </>
      )}
      {state === 'saving' && <div class="muted">Saving…</div>}
      {state === 'done' && <><div class="good" style={{ fontWeight: 600 }}>Saved.</div><a class="btn primary block" href="#/fast">Open Fast</a></>}
      {state === 'cancelled' && <><div class="muted">Not saved.</div><a class="btn block" href="#/today">Go to Today</a></>}
    </div>
  );
}

function QuickStrength({ model }: { model: Model }) {
  const { saveLog, toast } = useApp();
  const today = todayIso();
  const rows = strengthLevels(model.exercise, today).filter((r) => BUILT_IN.includes(r.key));
  const [edits, setEdits] = useState<Record<string, number>>({});
  const vals: Record<string, number> = { ...Object.fromEntries(rows.map((r) => [r.key, r.actual ?? 0])), ...edits };
  const [busy, setBusy] = useState(false);
  const step = (unit: string) => (unit === 'min' ? 0.25 : 5);
  const save = async () => {
    setBusy(true);
    try {
      const exercises = Object.fromEntries(rows.filter((r) => (vals[r.key] ?? 0) !== (r.actual ?? 0)).map((r) => [r.key, String(vals[r.key])]));
      const targets = Object.fromEntries(rows.filter((r) => r.key in exercises && r.target != null).map((r) => [r.key, r.target as number]));
      const r = await saveLog({ date: today, fields: {}, exercises, supps: {}, targets });
      toast(r.queued ? 'Saved on this device; it goes to your sheet when you are back online' : 'Strength saved');
      location.hash = '#/today';
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <b style={{ fontSize: '18px' }}>Strength, today</b>
      {rows.map((r) => {
        const v = vals[r.key] ?? 0;
        const s = step(r.unit);
        return (
          <div key={r.key} class="quick-row">
            <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{r.label}{r.unit === 'min' ? ' (min)' : ''}</div><div class="small muted">{r.target != null ? `level ${r.target}` : 'no target'}</div></div>
            <button class="btn" type="button" aria-label={`Less ${r.label}`} onClick={() => setEdits({ ...edits, [r.key]: Math.max(0, +(v - s).toFixed(2)) })}>−</button>
            <div class="quick-val">{v}</div>
            <button class="btn" type="button" aria-label={`More ${r.label}`} onClick={() => setEdits({ ...edits, [r.key]: +(v + s).toFixed(2) })}>+</button>
          </div>
        );
      })}
      <div class="small muted">Starts from what you've logged today, so a second set adds on.</div>
      <button class="btn primary block" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
    </div>
  );
}

type Recognition = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

function speechApi(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function QuickMeal({ model }: { model: Model }) {
  const { saveLog, fastOp, toast } = useApp();
  const today = todayIso();
  const run = runningFast(model.fasts);
  const [note, setNote] = useState('');
  const [time, setTime] = useState(timeOf(nowSerial()));
  const [endsFast, setEndsFast] = useState(!!run);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const Speech = speechApi();
  const talk = () => {
    if (!Speech) return;
    if (listening) { rec.current?.stop(); return; }
    const r = new Speech();
    r.lang = navigator.language || 'en-NZ';
    r.interimResults = true;
    r.continuous = false;
    const before = note ? `${note.trim()} ` : '';
    r.onresult = (e) => setNote(before + Array.from(e.results).map((x) => x[0].transcript).join(' '));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };
  const save = async () => {
    if (!note.trim() && !endsFast) return toast('Add a note first.');
    setBusy(true);
    try {
      if (note.trim()) {
        const old = String(model.byDate.get(today)?.f.mealNote ?? '').trim();
        const text = `${time} ${note.trim()}`;
        await saveLog({ date: today, fields: { mealNote: old ? `${old}; ${text}` : text }, exercises: {}, supps: {} });
      }
      if (endsFast && run) {
        const [h, m] = time.split(':').map(Number);
        let end = Math.floor(nowSerial()) + (h * 60 + m) / 1440;
        // Just after midnight, 23:50 means last night.
        if (end > nowSerial() + 1 / 1440) end -= 1;
        if (end <= run.start) {
          toast(`${note.trim() ? 'Meal saved, but your' : 'Your'} fast started at ${timeOf(run.start)}, after that time, so it's still running.`);
          location.hash = '#/today';
          return;
        }
        await fastOp({ kind: 'end', start: run.start, end, brokeWith: 'Food', note: '', target: run.target });
      }
      toast('Meal saved');
      location.hash = '#/today';
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <b style={{ fontSize: '18px' }}>Meal note</b>
      {Speech && <button class={`btn block${listening ? ' primary' : ''}`} type="button" onClick={talk}>{listening ? 'Listening… tap to stop' : 'Say it'}</button>}
      <label class="field">What you ate<textarea rows={3} value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} placeholder="e.g. two eggs, bacon, half an avocado" /></label>
      <div class="grid2">
        <label class="field">Time<input type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} /></label>
        {run && <label class="row" style={{ alignItems: 'center', gap: '8px', paddingTop: '18px' }}><input type="checkbox" checked={endsFast} onChange={(e) => setEndsFast((e.target as HTMLInputElement).checked)} style={{ width: '22px', height: '22px' }} />Ends my fast</label>}
      </div>
      <div class="small muted">Saved to today's Meal note in Tracking, with the time in front.{Speech ? ' Voice uses your phone\'s speech-to-text.' : ''}</div>
      <button class="btn primary block" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
    </div>
  );
}

export function QuickPage({ sub, arg }: { sub?: string; arg?: string }) {
  const { model } = useApp();
  return (
    <div class="page">
      <h1>Quick add</h1>
      {!model ? <div class="card muted">Loading your sheet…</div>
        : sub === 'fast-start' ? <QuickFast model={model} end={false} />
        : sub === 'fast-end' ? <QuickFast model={model} end />
        : sub === 'strength' ? <QuickStrength model={model} />
        : sub === 'meal' ? <QuickMeal model={model} />
        : sub === 'water' ? <QuickDrink model={model} name="Water" />
        : sub === 'coffee' ? <QuickDrink model={model} name="Coffee" />
        : sub === 'checkin' ? <div class="card"><CheckInForm model={model} date={todayIso()} part={isPart(arg) ? arg : undefined} onSaved={() => { location.hash = '#/today'; }} /></div>
        : (
          <div class="card stack">
            {sub === 'done' && <><div class="good" style={{ fontWeight: 600 }}>That one is saved.</div><a class="btn primary block" href="#/today">Go to Today</a></>}
            <a class="btn block" href="#/quick/fast-start">Start fast</a>
            <a class="btn block" href="#/quick/fast-end">End fast</a>
            <a class="btn block" href="#/quick/strength">Log strength</a>
            <a class="btn block" href="#/quick/meal">Meal note</a>
            <a class="btn block" href="#/quick/checkin">Check-in</a>
            <a class="btn block" href="#/quick/water">Add water</a>
            <a class="btn block" href="#/quick/coffee">Add coffee</a>
            <div class="small muted">Tip: long-press the app icon on your home screen for these.</div>
          </div>
        )}
    </div>
  );
}
