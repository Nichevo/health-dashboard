import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso, type IsoDate } from '../data/dates';
import { mean } from '../calc/stats';
import type { Model } from '../data/store';
import { LEAVE_OUT_BY_DEFAULT, LIFE_KINDS } from '../data/lifeEvents';
import { shortDate, signed } from '../ui/format';

// Life events: logged in Log, shaded on charts, and left out of tests.

export function LifeEventsCard({ date }: { date: IsoDate }) {
  const { model, addLifeEvent, endLifeEvent, toast } = useApp();
  const [kind, setKind] = useState<string>('');
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [leaveOut, setLeaveOut] = useState(true);
  const [saving, setSaving] = useState(false);
  const [all, setAll] = useState(false);
  if (!model) return null;
  const today = todayIso();
  const pick = (k: string) => {
    setKind(k === kind ? '' : k);
    setLeaveOut(LEAVE_OUT_BY_DEFAULT.has(k));
    setFrom(date);
  };
  const save = async () => {
    setSaving(true);
    try {
      await addLifeEvent({ kind, from, to: to && to >= from ? to : null, note: note.trim(), leaveOut });
      toast(`Saved: ${kind} from ${shortDate(from)}.`);
      setKind('');
      setTo('');
      setNote('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };
  const end = async (i: number) => {
    const e = model.lifeEvents[i];
    try {
      await endLifeEvent(e, today < e.from ? e.from : today);
      toast(`${e.kind} ended ${shortDate(today)}.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save.');
    }
  };
  const events = all ? model.lifeEvents : model.lifeEvents.slice(0, 3);
  const sick = model.lifeEvents.find((e) => e.kind === 'Sick' && e.from >= addDays(today, -21));
  const before = sick ? beforeSick(model, sick.from) : null;
  return (
    <div class="card">
      <span class="section-label">Something going on?</span>
      <div class="chips" style={{ marginTop: '8px' }}>
        {LIFE_KINDS.map((k) => (
          <button key={k} class="chip" aria-pressed={kind === k ? 'true' : 'false'} onClick={() => pick(k)}>
            <span class={`ev-dot ${k.toLowerCase()}`} /> {k}
          </button>
        ))}
      </div>
      {kind && (
        <div class="stack" style={{ marginTop: '12px', gap: '10px' }}>
          <div class="grid2">
            <label class="field">From<input type="date" value={from} max={today} onInput={(e) => setFrom((e.target as HTMLInputElement).value)} /></label>
            <label class="field">To<input type="date" value={to} min={from} onInput={(e) => setTo((e.target as HTMLInputElement).value)} /><span class="small muted">Leave empty while it's still going</span></label>
          </div>
          <label class="field">Note (optional)<input type="text" value={note} placeholder="e.g. head cold" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></label>
          <label class="switch-row"><input type="checkbox" checked={leaveOut} onChange={(e) => setLeaveOut((e.target as HTMLInputElement).checked)} /> Leave these days out of tests</label>
          <button class="btn primary" onClick={save} disabled={saving || !from}>{saving ? 'Saving…' : `Save ${kind.toLowerCase()}`}</button>
          <div class="small muted">Left out by default for Sick, Travel and Injury. Saved to a Life events tab in your sheet.</div>
        </div>
      )}
      {model.lifeEvents.length > 0 && (
        <>
          <h2 style={{ marginTop: '16px' }}>Recent life events</h2>
          <ul class="plain events">
            {events.map((e, i) => (
              <li key={e.row}>
                <span class={`ev-dot ${e.kind.toLowerCase()}`} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{e.kind}</b> <span class="muted">· {shortDate(e.from)}{e.to === e.from ? '' : ` – ${e.to ? shortDate(e.to) : 'now'}`}</span>
                  {e.note && <div class="small muted">{e.note}</div>}
                </div>
                <div class="small muted" style={{ textAlign: 'right' }}>
                  {e.leaveOut ? 'Left out of tests' : 'Kept in tests'}
                  {!e.to && <div><button class="link" onClick={() => end(i)}>It's over</button></div>}
                </div>
              </li>
            ))}
          </ul>
          {model.lifeEvents.length > 3 && <button class="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `See all ${model.lifeEvents.length}`}</button>}
        </>
      )}
      {before && (
        <div class="banner" style={{ marginTop: '12px' }}>
          <b>Before you got sick ({shortDate(sick!.from)}):</b> in the two nights before, your lowest heart rate was {signed(before.hr, 0, 'bpm')}{before.temp != null ? <> and skin temperature {signed(before.temp, 1, '°C')}</> : null} against the 4 weeks before. The illness warning in Tests watches for that pattern.
        </div>
      )}
    </div>
  );
}

/** Lowest HR and skin temperature on the 2 nights before a date, vs the 28 before those. */
function beforeSick(model: Model, from: IsoDate): { hr: number | null; temp: number | null } | null {
  const at = (d: IsoDate) => model.oura.byDate.get(d);
  const two = [addDays(from, -1), from].map(at);
  const base: number[] = [];
  for (let i = 2; i < 30; i++) { const v = at(addDays(from, -i))?.lowestHr; if (v != null) base.push(v); }
  const hrNow = mean(two.map((o) => o?.lowestHr).filter((v): v is number => v != null));
  const hrBase = base.length >= 10 ? mean(base) : null;
  const temp = mean(two.map((o) => o?.tempDev).filter((v): v is number => v != null));
  if (hrNow == null || hrBase == null) return null;
  return { hr: hrNow - hrBase, temp };
}
