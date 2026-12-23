import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { dueOn } from '../calc/supplements';
import { addDays, formatWithDay, todayIso, isIsoDate, type IsoDate } from '../data/dates';
import { hasScale } from '../data/dailyNumbers';
import { TRACKING_FIELDS } from '../data/fields';
import type { LogEntry } from '../data/write';
import { StatusBar } from '../ui/StatusBar';
import { LifeEventsCard } from './LifeEvents';
import { FastTodayCard } from './Fast';
import { DrinksCard } from './DrinksCard';
import { useEdits } from './useEdits';

const str = (v: unknown) => (v == null ? '' : String(v));

function Field({ label, value, onInput, mode = 'decimal', type = 'text', placeholder, wide }: {
  label: string; value: string; onInput: (v: string) => void; mode?: string; type?: string; placeholder?: string; wide?: boolean;
}) {
  return (
    <label class="field" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      {label}
      <input type={type} inputMode={mode as never} value={value} placeholder={placeholder} onInput={(e) => onInput((e.target as HTMLInputElement).value)} />
    </label>
  );
}

/** The daily entry form. Used as a page and beside Today on wide screens. */
export function LogForm({ date, compact }: { date: IsoDate; compact?: boolean }) {
  const { model, saveLog, toast } = useApp();
  const existing = model?.byDate.get(date);
  const initial = useMemo(() => {
    const fields: Record<string, string> = {};
    for (const f of TRACKING_FIELDS) if (f.loggable) fields[f.key] = str(existing?.f[f.key]);
    const exercises: Record<string, string> = {};
    for (const e of model?.cols.exercises ?? []) exercises[e.def.key] = str(existing?.ex[e.def.key]?.actual);
    const supps: Record<string, boolean> = {};
    for (const c of model?.cols.supplements ?? []) supps[c.name] = existing?.supps[c.name] ?? false;
    return { fields, exercises, supps };
  }, [existing, model]);
  const loadedAt = model?.snapshot.loadedAt ?? 0;
  const fieldEdits = useEdits<string>(date, loadedAt);
  const exEdits = useEdits<string>(date, loadedAt);
  const suppEdits = useEdits<boolean>(date, loadedAt);
  const form = {
    fields: { ...initial.fields, ...fieldEdits.edits },
    exercises: { ...initial.exercises, ...exEdits.edits },
    supps: { ...initial.supps, ...suppEdits.edits },
  };
  const [saving, setSaving] = useState(false);

  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;

  const setF = (k: string) => (v: string) => fieldEdits.edit({ [k]: v });
  const setE = (k: string) => (v: string) => exEdits.edit({ [k]: v });
  const toggle = (name: string) => suppEdits.edit({ [name]: !form.supps[name] });
  const supplements = model.cols.supplements;
  // Due that day from the Plan and your Supplement list (Taking only), not the old row-2 tags.
  const dueCols = new Set((model.supps?.items ?? []).filter((i) => i.column && dueOn(i, date).state === 'due').map((i) => i.column!.name));
  const daily = supplements.filter((c) => dueCols.has(c.name));
  const lastTarget = (key: string) => {
    if (date === todayIso()) return model.exercise.levels.get(key)?.level ?? null;
    for (let i = model.days.length - 1; i >= 0; i--) {
      const t = model.days[i].ex[key]?.target;
      if (t != null && model.days[i].date <= date) return t;
    }
    return null;
  };

  const save = async () => {
    setSaving(true);
    try {
      const targets = date === todayIso() ? Object.fromEntries(Object.entries(exEdits.edits).filter(([, v]) => v.trim() !== '').map(([k]) => [k, model.exercise.levels.get(k)?.level]).filter(([, v]) => v != null)) as Record<string, number> : undefined;
      // Only what you changed here: the rest may have changed elsewhere since this copy was read.
      const clear = [...Object.entries(fieldEdits.edits), ...Object.entries(exEdits.edits)].filter(([, v]) => v.trim() === '').map(([k]) => k);
      const entry: LogEntry = { date, fields: fieldEdits.edits, exercises: exEdits.edits, supps: suppEdits.edits, targets, ...(clear.length ? { clear } : {}) };
      const { plan, queued } = await saveLog(entry);
      for (const e of [fieldEdits, exEdits, suppEdits]) e.saved();
      const skipped = plan.skipped.length ? ` Skipped: ${plan.skipped.map((s) => `${s.label} (${s.reason})`).join(', ')}.` : '';
      toast(queued ? `Saved on this device; will sync when online.${skipped}` : plan.cells.length ? `Saved ${plan.cells.length} ${plan.cells.length === 1 ? 'value' : 'values'} to your sheet.${skipped}` : `Nothing new to save.${skipped}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const f = form.fields;
  return (
    <div class="stack">
      <div class="card stack">
        <div class="section-label">Morning</div>
        <div class="form-grid">
          <Field label="Weight (kg)" value={f.weight} onInput={setF('weight')} />
          <Field label="Ketosis level" value={f.ketosis} onInput={setF('ketosis')} />
          <Field label="Ketosis (ppm)" value={f.ketosisPpm} onInput={setF('ketosisPpm')} />
        </div>
        {hasScale(model.map, model.settings) && <a class="small" href={`#/data/${date}`} style={{ fontWeight: 600 }}>Body fat, water, muscle and the rest ›</a>}
        <div class="small muted">Blood pressure, morning (before coffee, average of two)</div>
        <div class="form-grid three">
          <Field label="Sys" mode="numeric" value={f.bpAmSys} onInput={setF('bpAmSys')} />
          <Field label="Dia" mode="numeric" value={f.bpAmDia} onInput={setF('bpAmDia')} />
          <Field label="Pulse" mode="numeric" value={f.bpAmPulse} onInput={setF('bpAmPulse')} />
        </div>
        {!compact && (
          <>
            <div class="small muted">Blood pressure, evening (before bed)</div>
            <div class="form-grid three">
              <Field label="Sys" mode="numeric" value={f.bpPmSys} onInput={setF('bpPmSys')} />
              <Field label="Dia" mode="numeric" value={f.bpPmDia} onInput={setF('bpPmDia')} />
              <Field label="Pulse" mode="numeric" value={f.bpPmPulse} onInput={setF('bpPmPulse')} />
            </div>
          </>
        )}
      </div>

      <div class="card stack">
        <div class="section-label">Fasting (counts on the day it ended)</div>
        <div class="form-grid">
          <Field label="Last meal" type="time" value={f.fastStart} onInput={setF('fastStart')} />
          <Field label="Broke fast" type="time" value={f.fastEnd} onInput={setF('fastEnd')} />
        </div>
      </div>

      {model.cols.exercises.some((e) => e.actual) && (
        <div class="card stack">
          <div class="section-label">Exercise</div>
          <div class="form-grid three">
            {model.cols.exercises.filter((e) => e.actual).map((e) => {
              const t = lastTarget(e.def.key);
              return <Field key={e.def.key} label={`${e.def.label}${e.def.unit === 'min' ? ' (min)' : ''}`} value={form.exercises[e.def.key]} onInput={setE(e.def.key)} placeholder={t != null ? `level ${t}` : ''} />;
            })}
          </div>
          <div class="small muted">Easier with + and − and a timer on the <a href="#/exercise">Exercise</a> tab. Walking comes from Oura.</div>
        </div>
      )}

      {!compact && supplements.length > 0 && (
        <div class="card stack">
          <div class="between">
            <div class="section-label">Supplements <span class="muted" style={{ fontWeight: 400 }}>· x only; tick on Today to log amounts</span></div>
            {daily.length > 0 && (
              <button class="btn" style={{ minHeight: '36px' }} onClick={() => suppEdits.edit(Object.fromEntries(daily.map((c) => [c.name, true])))}>
                All due ✓
              </button>
            )}
          </div>
          <div class="chips">
            {supplements.map((c) => (
              <button key={c.name} class="chip" aria-pressed={form.supps[c.name] ? 'true' : 'false'} title={c.plan || 'Not on plan'} onClick={() => toggle(c.name)}>
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div class="card">
        <label class="field">
          <span class="section-label">Meal note</span>
          <textarea rows={2} value={f.mealNote} placeholder="What you ate, if it's not in FatSecret" onInput={(e) => setF('mealNote')((e.target as HTMLTextAreaElement).value)} />
        </label>
      </div>

      <button class="btn primary block" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save to sheet'}</button>
      <div class="small muted" style={{ textAlign: 'center' }}>Only changed values are written; empty a box to clear its cell. Cells with formulas are never touched.</div>
    </div>
  );
}

export function LogPage({ date: param }: { date?: string }) {
  const today = todayIso();
  const date = param && isIsoDate(param) && param <= today ? param : today;
  const go = (d: IsoDate) => (location.hash = `#/track/${d}`);
  const { model } = useApp();
  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <h1>Track</h1>
      {date === today && model && (
        <>
          <FastTodayCard model={model} />
          <div class="row" style={{ flexWrap: 'wrap' }}>
            <a class="btn small-btn" href="#/fast/clock">Day clock</a>
            <a class="btn small-btn" href="#/fast/timer">Fast timer</a>
            <a class="btn small-btn" href="#/fast/history">Fast history</a>
            <a class="btn small-btn" href="#/fast/days">Your days</a>
          </div>
          <DrinksCard model={model} />
        </>
      )}
      <div class="between">
        <h2 style={{ margin: 0 }}>Day log</h2>
        <div class="row">
          <button class="btn" aria-label="Previous day" onClick={() => go(addDays(date, -1))}>‹</button>
          <span style={{ fontWeight: 600, minWidth: '92px', textAlign: 'center' }}>{formatWithDay(date)}</span>
          <button class="btn" aria-label="Next day" disabled={date >= today} onClick={() => go(addDays(date, 1))}>›</button>
        </div>
      </div>
      <div class="between small" style={{ fontWeight: 600 }}>
        <a href={`#/data/${date}`}>Daily numbers, any day ›</a>
        <a href={`#/day/${date}`}>See the whole day ›</a>
      </div>
      <StatusBar />
      <LogForm date={date} />
      <LifeEventsCard date={date} />
    </div>
  );
}
