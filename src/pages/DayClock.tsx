import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, type IsoDate } from '../data/dates';
import { dateOf, nowSerial, runningFast, serialFrom, timeOf } from '../data/fasts';
import type { SleepTap } from '../data/sleepTimes';
import { biteBuckets, biteToBed, clockWindow, dayHabits, fastAt, noonWindow, spans, upToFood, type Night, type Span } from '../calc/day';
import { clockHms, hm } from '../calc/fasts';
import { openBedTap, type Model } from '../data/store';
import { Tile } from '../ui/Tile';
import { fmt } from '../ui/format';

// The day clock: one 24-hour circle with midnight at the top. The outer ring is
// food (eating, fasting, still to go to the target), the inner ring is sleep:
// Oura's bed and wake times once they sync, your own taps before then. Your
// taps stay as a thin line inside, so the two can be compared.

const COLORS: Record<Span['kind'], string> = {
  eat: 'var(--eat)',
  fast: 'var(--accent)',
  target: 'var(--accent-faint)',
  sleep: 'var(--sleep)',
  tap: 'var(--sleep)',
};

const C = 150;
const R_FOOD = 118;
const R_SLEEP = 92;
const R_TAP = 105;

/** Point on a ring for a sheet serial (its clock time; midnight at the top). */
function pt(s: number, r: number): [number, number] {
  const a = (s - Math.floor(s)) * 2 * Math.PI - Math.PI / 2;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}

function arc(a: number, b: number, r: number): string {
  if (b - a >= 1 - 1e-6) return `M ${C} ${C - r} A ${r} ${r} 0 1 1 ${C - 0.01} ${C - r}`;
  const [x1, y1] = pt(a, r);
  const [x2, y2] = pt(b, r);
  const large = b - a > 0.5 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** Latest night that has started by now. */
export function lastNight(nights: Night[], now: number): Night | null {
  for (let i = nights.length - 1; i >= 0; i--) {
    const n = nights[i];
    if ((n.bed ?? n.up ?? Infinity) <= now) return n;
  }
  return null;
}

export function DayClockCard({ model, now, onEnd }: { model: Model; now: number; onEnd?: () => void }) {
  const { sleepOp, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const today = todayIso();
  const goal = model.settings.fastGoalHours;
  const run = runningFast(model.fasts);
  const target = run ? run.target ?? goal : null;
  const targetAt = run && target != null ? run.start + target / 24 : null;
  const win = clockWindow(now, targetAt);
  const parts = spans(model.fasts, model.nights, win.from, win.to, now, goal);
  const night = lastNight(model.nights, now);
  const open = openBedTap(model, now);
  const lastDone = [...model.fasts].reverse().find((f) => f.end != null && !f.leaveOut) ?? null;
  const asleepNow = !!open;
  const hour = Number(timeOf(now).slice(0, 2));
  const bedtime = !asleepNow && (hour >= 20 || hour < 3);

  const tap = async (kind: 'bed' | 'up') => {
    setBusy(true);
    try {
      const at = nowSerial();
      await sleepOp(kind === 'bed' ? { kind: 'bed', at } : { kind: 'up', bed: open?.bed ?? null, at });
      toast(kind === 'bed' ? `Bed at ${timeOf(at)} saved. Good night.` : `Up at ${timeOf(at)} saved.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const ticks = Array.from({ length: 24 }, (_, h) => {
    const s = h / 24;
    const major = h % 6 === 0;
    const [x1, y1] = pt(s, R_FOOD + 13);
    const [x2, y2] = pt(s, R_FOOD + (major ? 22 : 18));
    return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted)" stroke-width={major ? 2 : 1} />;
  });
  const labels = [0, 6, 12, 18].map((h) => {
    const [x, y] = pt(h / 24, R_FOOD + 33);
    return <text key={h} x={x} y={y} text-anchor="middle" dominant-baseline="middle" font-size="12" font-weight="600" fill="var(--muted)">{String(h).padStart(2, '0')}</text>;
  });
  const [nx, ny] = pt(now, R_FOOD);

  const ring = (kind: Span['kind']) => parts.filter((p) => p.kind === kind);
  const lastBite = run?.start ?? null;
  const bedGap = night?.bed != null ? (() => { const f = fastAt(model.fasts, night.bed!, now); return f ? (night.bed! - f.start) * 24 : null; })() : null;
  const sinceUp = night?.up != null && run && night.up > run.start ? (now - night.up) * 24 : null;
  const upFood = night?.up != null && lastDone?.end != null && lastDone.end > night.up && lastDone.start < night.up ? (lastDone.end - night.up) * 24 : null;
  const slept = night?.sleepMin != null ? night.sleepMin / 60 : night?.bed != null && night.up != null ? (night.up - night.bed) * 24 : null;

  const describe = [
    run ? `fasting ${hm((now - run.start) * 24)}` : lastDone?.end != null ? `eating since ${timeOf(lastDone.end)}` : '',
    night?.bed != null ? `bed ${timeOf(night.bed)}` : '',
    night?.up != null ? `up ${timeOf(night.up)}` : '',
  ].filter(Boolean).join(', ');

  return (
    <>
      <div class="card stack" style={{ gap: '10px', alignItems: 'center' }}>
        <div class="day-clock">
          <svg viewBox="-24 -24 348 348" role="img" aria-label={`24-hour clock, midnight at the top: ${describe || 'nothing logged yet'}`}>
            <circle cx={C} cy={C} r={R_FOOD} fill="none" stroke="var(--grid)" stroke-width="18" />
            <circle cx={C} cy={C} r={R_SLEEP} fill="none" stroke="var(--grid)" stroke-width="18" />
            {ticks}
            {labels}
            {ring('eat').map((p, i) => <path key={`e${i}`} d={arc(p.a, p.b, R_FOOD)} fill="none" stroke={COLORS.eat} stroke-width="18" />)}
            {ring('fast').map((p, i) => <path key={`f${i}`} d={arc(p.a, p.b, R_FOOD)} fill="none" stroke={COLORS.fast} stroke-width="18" />)}
            {ring('target').map((p, i) => <path key={`t${i}`} d={arc(p.a, p.b, R_FOOD)} fill="none" stroke={COLORS.target} stroke-width="18" />)}
            {ring('sleep').map((p, i) => <path key={`s${i}`} d={arc(p.a, p.b, R_SLEEP)} fill="none" stroke={COLORS.sleep} stroke-width="18" />)}
            {ring('tap').map((p, i) => <path key={`p${i}`} d={arc(p.a, p.b, R_TAP)} fill="none" stroke={COLORS.tap} stroke-width="3" stroke-dasharray="4 4" stroke-linecap="round" />)}
            {targetAt != null && targetAt > now && targetAt <= win.to && (() => { const [x, y] = pt(targetAt, R_FOOD); return <circle cx={x} cy={y} r="5" fill="var(--card)" stroke="var(--accent)" stroke-width="2.5" />; })()}
            <circle cx={nx} cy={ny} r="7" fill="var(--card)" stroke="var(--ink)" stroke-width="3" />
          </svg>
          <div class="day-clock-center">
            <div class="small muted" style={{ fontWeight: 500 }}>Now {timeOf(now)} · {asleepNow ? 'in bed' : run ? 'fasting' : 'eating window'}</div>
            <div class="fast-clock">{clockHms(run ? (now - run.start) * 24 : lastDone?.end != null ? (now - lastDone.end) * 24 : 0)}</div>
            {run && target != null && (
              <div style={{ fontSize: '13px', fontWeight: 600, color: (now - run.start) * 24 >= target ? 'var(--good)' : 'var(--accent)' }}>
                {(now - run.start) * 24 >= target ? `${target} h target met` : `${hm(target - (now - run.start) * 24)} to ${target} h`}
              </div>
            )}
            {slept != null && <div class="small muted" style={{ marginTop: '4px' }}>Slept {hm(slept)}</div>}
          </div>
        </div>
        <div class="legend" style={{ justifyContent: 'center' }}>
          <span><i style={{ background: 'var(--eat)' }} />Eating</span>
          <span><i style={{ background: 'var(--accent)' }} />Fast</span>
          {run && <span><i style={{ background: 'var(--accent-faint)' }} />To target</span>}
          <span><i style={{ background: 'var(--sleep)' }} />Asleep</span>
          {ring('tap').length > 0 && <span><i class="dash" />Your taps</span>}
        </div>
      </div>

      <div class="card" style={{ padding: '4px 16px 10px' }}>
        {run && lastBite != null && <TimeRow color="var(--eat)" label="Last bite" value={when(lastBite, today)} />}
        {!run && lastDone?.end != null && <TimeRow color="var(--eat)" label="First food" value={when(lastDone.end, today)} note={`after ${hm((lastDone.end - lastDone.start) * 24)} fast`} />}
        {night?.bed != null && <TimeRow color="var(--sleep)" label="Bed" value={when(night.bed, today)} note={sourceNote(night, 'bed')} onEdit={() => setEditing(true)} />}
        {open && night?.from !== 'You' && <TimeRow color="var(--sleep)" label="Bed (your tap)" value={when(open.bed!, today)} note="waiting for I'm up" />}
        {night?.up != null && <TimeRow color="var(--sleep)" label="Up" value={when(night.up, today)} note={sourceNote(night, 'up')} onEdit={() => setEditing(true)} />}
        {run && targetAt != null && <TimeRow color="var(--accent-faint)" label={`Target ${target} h`} value={when(targetAt, today)} />}
        <div class="small muted" style={{ paddingTop: '8px' }}>
          {[
            bedGap != null ? `Last bite to bed: ${hm(bedGap)}.` : '',
            sinceUp != null ? `Up to first food: so far ${hm(sinceUp)}.` : upFood != null ? `Up to first food: ${hm(upFood)}.` : '',
          ].filter(Boolean).join(' ') || 'Times show here as you log fasts and sleep.'}
        </div>
      </div>

      {editing && (
        <SleepEdit
          tap={night?.tap ?? open ?? undefined}
          fallback={night ? { bed: night.bed, up: night.up } : { bed: null, up: null }}
          oura={night?.from === 'Oura'}
          onDone={() => setEditing(false)}
        />
      )}
      {onEnd && run && <button class="btn primary block" onClick={onEnd}>End fast</button>}
      <div class="row" style={{ gap: '8px' }}>
        <button class={`btn ${bedtime ? 'soft' : ''}`} style={{ flex: 1 }} disabled={busy || asleepNow} onClick={() => tap('bed')}>Going to bed</button>
        <button class={`btn ${asleepNow ? 'soft' : ''}`} style={{ flex: 1 }} disabled={busy} onClick={() => tap('up')}>I'm up</button>
      </div>
      <div class="small muted">Your taps go in the Sleep times tab and show straight away. Once Oura syncs that night, its bed and wake times take over on the clock, and your taps stay beside them as a dashed line.</div>
    </>
  );
}

function sourceNote(n: Night, which: 'bed' | 'up'): string {
  if (n.from === 'You') return 'your tap';
  const t = n.tap?.[which];
  if (t == null) return 'Oura';
  const diff = Math.round(((n[which] ?? t) - t) * 1440);
  return `Oura · your tap ${timeOf(t)}${diff ? `, ${Math.abs(diff)} min ${diff > 0 ? 'earlier' : 'later'}` : ''}`;
}

function TimeRow({ color, label, value, note, onEdit }: { color: string; label: string; value: string; note?: string; onEdit?: () => void }) {
  const body = (
    <>
      <span class="time-dot" style={{ background: color }} />
      <span>{label}{onEdit && <span class="small" style={{ color: 'var(--accent)', fontWeight: 600, marginLeft: '8px' }}>Edit</span>}</span>
      <span style={{ textAlign: 'right' }}><b>{value}</b>{note && <span class="small muted" style={{ display: 'block' }}>{note}</span>}</span>
    </>
  );
  return onEdit ? <button type="button" class="time-row as-button" onClick={onEdit}>{body}</button> : <div class="time-row">{body}</div>;
}

/** Change your own bed and up times for a night. Oura's times stay as Oura recorded them. */
function SleepEdit({ tap, fallback, oura, onDone }: { tap?: SleepTap; fallback: { bed: number | null; up: number | null }; oura: boolean; onDone: () => void }) {
  const { saveSleepTap, toast } = useApp();
  const bed0 = tap ? tap.bed : fallback.bed;
  const up0 = tap ? tap.up : fallback.up;
  const [bd, setBd] = useState(bed0 != null ? dateOf(bed0) : '');
  const [bt, setBt] = useState(bed0 != null ? timeOf(bed0) : '');
  const [ud, setUd] = useState(up0 != null ? dateOf(up0) : '');
  const [ut, setUt] = useState(up0 != null ? timeOf(up0) : '');
  const [saving, setSaving] = useState(false);
  const bed = bd && bt ? serialFrom(bd, bt) : null;
  const up = ud && ut ? serialFrom(ud, ut) : null;
  const ok = (bed != null || up != null) && (bed == null || up == null || up > bed) && (up == null || up <= nowSerial() + 1 / 1440);
  const input = (label: string, type: string, value: string, set: (v: string) => void) => (
    <label class="field">
      {label}
      <input type={type} value={value} onInput={(e) => set((e.target as HTMLInputElement).value)} />
    </label>
  );
  const save = async () => {
    if (!ok) return;
    setSaving(true);
    try {
      const source = tap ? (/edited/i.test(tap.source) ? tap.source : `${tap.source || 'App'}, edited`) : 'Added';
      await saveSleepTap({ bed, up, source, note: tap?.note ?? '' }, tap);
      toast('Sleep times saved.');
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div class="card stack" style={{ gap: '12px' }}>
      <h2 style={{ margin: 0 }}>Change your bed and up times</h2>
      <div class="section-label">Went to bed</div>
      <div class="form-grid">{input('Date', 'date', bd, setBd)}{input('Time', 'time', bt, setBt)}</div>
      <div class="section-label">Got up</div>
      <div class="form-grid">{input('Date', 'date', ud, setUd)}{input('Time', 'time', ut, setUt)}</div>
      {!ok && <div class="small" style={{ color: 'var(--bad)' }}>Up has to be after bed, and not in the future.</div>}
      {bed != null && up != null && up > bed && <div class="small muted">In bed {hm((up - bed) * 24)}.</div>}
      <div class="row" style={{ gap: '8px' }}>
        <button class="btn primary" style={{ flex: 1 }} disabled={!ok || saving} onClick={save}>Save</button>
        <button class="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button>
      </div>
      <div class="small muted">
        {oura ? "This changes your own times in the Sleep times tab. The clock keeps showing Oura's times for this night, with yours beside them." : 'Saved in the Sleep times tab and marked as edited.'}
      </div>
    </div>
  );
}

/** "Today 07:50", "Yesterday 19:15" or "Mon 16 Nov 19:15". */
function when(s: number, today: IsoDate): string {
  const d = dateOf(s);
  const day = d === today ? '' : d === addDays(today, -1) ? 'Yesterday ' : d === addDays(today, 1) ? 'Tomorrow ' : `${formatWithDay(d)} `;
  return `${day}${timeOf(s)}`;
}

// ---------- Your days: the week as strips ----------

export function DayWeek({ model, now }: { model: Model; now: number }) {
  const today = todayIso();
  const goal = model.settings.fastGoalHours;
  // Evenings: the last 7, oldest first. Each strip runs noon to noon.
  const evenings = Array.from({ length: 7 }, (_, i) => addDays(today, i - 7));
  const habits = dayHabits(model.fasts, model.nights, today, now);
  const gaps = biteToBed(model.fasts, model.nights, now);
  const buckets = biteBuckets(gaps, model.oura.byDate, addDays(today, -180));
  const u2f = upToFood(model.fasts, model.nights);
  const L = 40;
  const W = 340;
  const RW = W - L;
  const rowH = 28;
  const x = (s: number, from: number) => L + ((s - from) * RW);
  const shift = habits.lastBiteShift;

  return (
    <div class="page fast">
      <div class="row" style={{ gap: '8px', alignItems: 'center' }}>
        <a class="btn" href="#/fast" aria-label="Back to Fast">‹</a>
        <h1>Your days</h1>
      </div>
      <div class="card">
        <div class="section-label">Last 7 days, noon to noon</div>
        <svg viewBox={`0 0 ${W} ${evenings.length * rowH + 22}`} role="img" aria-label="Eating, fasting and sleep for each of the last 7 days" style={{ width: '100%', display: 'block', marginTop: '8px' }}>
          {evenings.map((d, i) => {
            const w = noonWindow(d);
            const y = i * rowH;
            const ps = spans(model.fasts, model.nights, w.from, w.to, now, goal).filter((p) => p.kind !== 'target' && p.kind !== 'tap');
            return (
              <g key={d}>
                <text x="0" y={y + 13} font-size="12" font-weight="600" fill="var(--ink-2)">{formatWithDay(d).slice(0, 3)}</text>
                <rect x={L} y={y + 2} width={RW} height="14" rx="4" fill="var(--grid)" />
                {ps.filter((p) => p.kind !== 'sleep').map((p, j) => <rect key={j} x={x(p.a, w.from)} y={y + 2} width={Math.max(1, (p.b - p.a) * RW)} height="14" fill={COLORS[p.kind]} />)}
                {ps.filter((p) => p.kind === 'sleep').map((p, j) => <rect key={`s${j}`} x={x(p.a, w.from)} y={y + 18} width={Math.max(1, (p.b - p.a) * RW)} height="6" rx="3" fill={COLORS.sleep} />)}
              </g>
            );
          })}
          {[12, 18, 0, 6, 12].map((h, i) => (
            <text key={i} x={L + (i * RW) / 4} y={evenings.length * rowH + 16} text-anchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'} font-size="11" fill="var(--muted)">{String(h).padStart(2, '0')}</text>
          ))}
        </svg>
        <div class="legend" style={{ marginTop: '6px' }}>
          <span><i style={{ background: 'var(--eat)' }} />Eating</span>
          <span><i style={{ background: 'var(--accent)' }} />Fast</span>
          <span><i style={{ background: 'var(--sleep)' }} />Asleep</span>
        </div>
      </div>
      <div class="tiles wide">
        <Tile label="Typical last bite" value={habits.lastBite ?? '–'} sub={shift == null ? 'last 30 days' : shift === 0 ? 'same as the month before' : `${Math.abs(shift)} min ${shift < 0 ? 'earlier' : 'later'} than the month before`} subClass={shift == null || shift === 0 ? '' : shift < 0 ? 'good' : 'bad'} />
        <Tile label="Typical bed" value={habits.bed ?? '–'} sub={`${habits.bedNights} nights, last 30 days`} />
        <Tile label="Last bite to bed" value={habits.biteToBed != null ? hm(habits.biteToBed) : '–'} sub="typical, last 30 days" />
        <Tile label="Up to first food" value={habits.upToFood != null ? hm(habits.upToFood) : '–'} sub={`part of your fast · ${[...u2f.keys()].filter((d) => d >= addDays(today, -29)).length} mornings`} />
      </div>
      <div class="card">
        <div class="section-label">Last bite to bed and that night</div>
        <div class="small muted" style={{ marginBottom: '6px' }}>Last 6 months. That night's sleep from Oura.</div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Last bite to bed</th><th style={{ textAlign: 'right' }}>Nights</th><th style={{ textAlign: 'right' }}>Sleep score</th><th style={{ textAlign: 'right' }}>Lowest HR</th></tr></thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.label}><td>{b.label}</td><td style={{ textAlign: 'right' }}>{b.nights}</td><td style={{ textAlign: 'right' }}>{fmt(b.sleep, 0)}</td><td style={{ textAlign: 'right' }}>{fmt(b.lowestHr, 0)}</td></tr>
            ))}
          </tbody>
        </table></div>
        <div class="small muted" style={{ marginTop: '8px' }}>"Last bite to bed" is also a habit Findings checks, under Evening.</div>
      </div>
    </div>
  );
}
