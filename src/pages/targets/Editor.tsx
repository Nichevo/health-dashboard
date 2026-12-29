import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, type IsoDate } from '../../data/dates';
import { clockMin, clockText, firstSaved, isClock, isOwn, KIND_LABEL, newTargetId, plusMonths, type Goal, type Target, type TargetKind } from '../../data/targets';
import type { Reward, RewardChange } from '../../data/rewards';
import { average, checksFor, lastLevel, measureFor, rate, stepUp, targetText, type Check, type RewardState, type TargetData } from '../../calc/targets';
import { rewardText, type TargetMeasure } from '../../calc/targetMeasures';
import { shortDate } from '../../ui/format';
import { DayDots } from './charts';

// Setting one target: its number, with every day you've had so far against it
// and what to know about it, before it's saved.

/** Rewards whose words say the same result as a target. `months` stays how long you had to keep a habit. */
export const wordsFor = (x: TargetData, g: Goal, r?: RewardState) => rewardText(x.measures, g.kind === 'hold' ? g : { ...g, months: r?.goal && (r.goal.kind === 'days' || r.goal.kind === 'avg') ? r.goal.months : 3 });

export const money = (n: number | null) => (n == null ? '' : `$${n.toLocaleString('en-NZ')}`);
export const rewardName = (r: Pick<Reward, 'item' | 'cost'>) => `${r.item || 'No reward picked yet'}${r.cost != null ? ` (${money(r.cost)})` : ''}`;

export function Checks({ checks, onFix }: { checks: Check[]; onFix?: (c: Partial<Target>) => void }) {
  return (
    <>
      {checks.map((c) => (
        <div key={c.title} class={`tg-check ${c.tone}`}>
          <b>{c.title}</b>
          {c.text && <span>{c.text}</span>}
          {c.fix && onFix && <button class="btn small-btn" type="button" onClick={() => onFix(c.fix!.change)}>{c.fix.label}</button>}
        </div>
      ))}
    </>
  );
}

/** Something to start from: a number near where you are now, one step further. */
export function newDraft(x: TargetData, m: TargetMeasure, year: number): Target {
  const first = `${year}-01-01`;
  const base: Target = { id: '', year, measure: m.key, dir: m.dir, value: m.start, kind: 'days', days: 4, months: 6, from: null, by: null, steps: [], done: [], saved: x.today, dropped: false, note: '', row: 0 };
  if (isOwn(m.key)) return { ...base, kind: 'once', value: 12, by: `${year}-12-31` };
  if (m.smooth) {
    const now = lastLevel(x, m.key, x.today, 60);
    const round = m.key === 'weight' ? 5 : m.step >= 1 ? m.step : 1;
    const from = x.today > first ? x.today : first;
    const by = addDays(plusMonths(`${plusMonths(from, 3).slice(0, 8)}01`, 1), -1);
    return { ...base, kind: 'once', value: now == null ? m.start : m.dir === 'under' ? Math.ceil(now / round - 1) * round : Math.floor(now / round + 1) * round, by: by.slice(0, 4) === String(year) ? by : `${year}-12-31` };
  }
  const avg = m.key === 'protein' ? average(x, m.key, addDays(x.today, -28), x.today).avg : null;
  if (avg != null) base.value = Math.max(m.step, Math.round((avg * 1.2) / m.step) * m.step);
  const r = rate(x, base, addDays(x.today, -28), x.today);
  return { ...base, days: r == null ? 4 : Math.min(7, Math.floor(r) + 1) };
}

const kindsFor = (m: TargetMeasure): TargetKind[] => (isOwn(m.key) ? ['once'] : m.yes ? ['days'] : isClock(m.key) ? ['days', 'avg'] : ['days', 'avg', 'once', 'hold']);

/** The number of a target: a time for bedtime, else a number. */
export function ValueField({ m, value, onChange, label = 'Number' }: { m: TargetMeasure; value: number; onChange: (v: number) => void; label?: string }) {
  if (m.yes) return null;
  return isClock(m.key)
    ? <label class="field">By<input type="time" value={clockText(value)} onInput={(e) => { const v = clockMin((e.target as HTMLInputElement).value); if (v != null) onChange(v); }} /></label>
    : <label class="field">{label}{m.unit ? ` (${m.unit})` : ''}<input type="number" inputMode="decimal" step="any" value={Number.isFinite(value) ? String(Math.round(value * 100) / 100) : ''} onInput={(e) => { const t = (e.target as HTMLInputElement).value; onChange(t.trim() === '' ? NaN : Number(t)); }} /></label>;
}

export function Editor({ x, start, others, rewards, onDone }: { x: TargetData; start: Target; others: Target[]; rewards: RewardState[]; onDone: () => void }) {
  const { model, saveTargets, toast } = useApp();
  const [t, setT] = useState(start);
  const [give, setGive] = useState('');
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const fresh = !start.id;
  const m = measureFor(x, t);
  const set = (c: Partial<Target>) => setT((o) => {
    const n = { ...o, ...c };
    // A habit that steps up keeps ending on the number of days you set.
    if (c.days != null && o.steps.length && !c.steps) n.steps = c.days > 1 ? stepUp(Math.min(o.steps[0].days - 0.5, c.days - 1), c.days, o.steps[0].from) : [];
    if (c.kind && c.kind !== 'days') n.steps = [];
    return n;
  });
  const checks = checksFor(x, t, others);
  const mine = fresh ? [] : rewards.filter((r) => r.target?.id === start.id && !r.reward.check);
  const free = rewards.filter((r) => !r.reward.check && !mine.includes(r) && r.reward.item);
  const begins = t.from ?? (x.today > `${t.year}-01-01` ? (fresh ? x.today : firstSaved(x.model.targets, t.id)) : `${t.year}-01-01`);

  const save = async (dropped = false) => {
    setBusy(true);
    try {
      const id = t.id || newTargetId(model?.targets ?? []);
      const { row: _, ...rest } = t;
      const target = { ...rest, id, saved: x.today, dropped };
      const changes: RewardChange[] = [];
      if (!dropped) {
        const now = targetText(x, t) !== targetText(x, start);
        for (const r of mine) if (now) changes.push({ was: r.reward, now: { ...r.reward, achievement: wordsFor(x, t, r) } });
        const chosen = free.find((r) => String(r.reward.row) === give);
        if (chosen) changes.push({ was: chosen.reward, now: { ...chosen.reward, achievement: wordsFor(x, t) } });
      }
      await saveTargets([{ target, what: targetText(x, t) }], changes);
      toast(dropped ? 'Dropped' : 'Target saved');
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const date = (label: string, value: IsoDate | null, key: 'from' | 'by') => <label class="field">{label}<input type="date" value={value ?? ''} onInput={(e) => set({ [key]: (e.target as HTMLInputElement).value || null })} /></label>;
  const kinds = kindsFor(m);
  return (
    <div class="tg-edit">
      <b>{m.label}</b>
      {kinds.length > 1 && (
        <div class="chips" role="group" aria-label="Kind of target">
          {kinds.map((k) => <button key={k} type="button" class="chip" aria-pressed={t.kind === k ? 'true' : 'false'} onClick={() => set({ kind: k })}>{KIND_LABEL[k]}</button>)}
        </div>
      )}
      <div class="tg-form">
        {!m.yes && !isClock(m.key) && !isOwn(m.key) && <label class="field">Direction<select value={t.dir} onChange={(e) => set({ dir: (e.target as HTMLSelectElement).value as Target['dir'] })}><option value="under">Under</option><option value="over">At least</option></select></label>}
        <ValueField m={m} value={t.value} onChange={(value) => set({ value })} label={isOwn(m.key) ? 'How many' : 'Number'} />
        {t.kind === 'days' && <label class="field">{m.night ? 'Nights' : 'Days'} a week<input type="number" min="1" max="7" inputMode="numeric" value={t.days} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 7) set({ days: n }); }} /></label>}
        {t.kind === 'hold' && <label class="field">For (months)<input type="number" min="1" max="36" inputMode="numeric" value={t.months} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 36) set({ months: n }); }} /></label>}
        {t.kind === 'once' && date('By', t.by, 'by')}
        {t.kind === 'hold' ? date('Counting since', t.from, 'from') : t.kind !== 'once' && date('From', begins, 'from')}
      </div>
      {t.kind === 'hold' && <div class="small muted">Leave "Counting since" empty to start on the first day you get there. It goes by your 7-day average: a stretch over it pauses the count, and only 2 full weeks over start it again.</div>}
      {t.steps.length > 0 && (
        <div class="banner between"><span>Steps up: {t.steps.map((s) => `${s.days} from ${shortDate(s.from)}`).join(', ')}</span><button class="btn small-btn" type="button" onClick={() => set({ steps: [] })}>Start at {t.days}</button></div>
      )}
      {!isOwn(m.key) && Number.isFinite(t.value) && <DayDots x={x} t={t} />}
      <Checks checks={checks} onFix={set} />
      {mine.length > 0 && <div class="tg-gift">Reward: {mine.map((r) => rewardName(r.reward)).join(', ')}</div>}
      {free.length > 0 && (
        <label class="field">{mine.length ? 'Add another reward' : 'Reward'}
          <select value={give} onChange={(e) => setGive((e.target as HTMLSelectElement).value)}>
            <option value="">None</option>
            {free.map((r) => <option key={r.reward.row} value={String(r.reward.row)}>{rewardName(r.reward)}, now for {r.reward.achievement || 'nothing yet'}</option>)}
          </select>
        </label>
      )}
      <div class="tg-acts">
        <button class="btn primary" type="button" disabled={busy || checks.some((c) => c.stop)} onClick={() => save()}>{busy ? 'Saving…' : fresh ? 'Add this target' : 'Save'}</button>
        <button class="btn" type="button" disabled={busy} onClick={onDone}>Cancel</button>
        {!fresh && (dropping
          ? <button class="btn danger" type="button" disabled={busy} onClick={() => save(true)}>Yes, drop it</button>
          : <button class="btn quiet" type="button" disabled={busy} onClick={() => setDropping(true)}>Drop it</button>)}
      </div>
      {dropping && <div class="small muted">Months that are over stay in your review.</div>}
    </div>
  );
}
