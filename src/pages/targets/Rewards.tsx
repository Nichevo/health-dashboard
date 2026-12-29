import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { isOwn, type Goal, type Target } from '../../data/targets';
import type { Reward, RewardChange } from '../../data/rewards';
import { dateText, lastLevel, measureFor, pathOf, pathReaches, targetText, type RewardState, type TargetData } from '../../calc/targets';
import { goalText, measureOf, numberText, readGoal, rewardText } from '../../calc/targetMeasures';
import { KIND_LABEL, plusMonths, type TargetKind } from '../../data/targets';
import { shortDate } from '../../ui/format';
import { ValueField, money } from './Editor';

// Your rewards for a year, from your own Reward Centre: what earns each one,
// when your path gets there, and adding, changing and removing them.

const blank = (year: number): Omit<Reward, 'row'> => ({ year, item: '', cost: null, achievement: '', check: '', date: null, details: '', more: '' });

/** Rewards of the year before that nobody earned and that aren't in this year yet. */
export function leftFrom(all: Reward[], year: number): Reward[] {
  const here = new Set(all.filter((r) => r.year === year).map((r) => `${r.item}|${r.achievement}`.toLowerCase()));
  const items = new Set(all.filter((r) => r.year === year && r.item).map((r) => r.item.toLowerCase()));
  return all.filter((r) => r.year === year - 1 && !r.check && !here.has(`${r.item}|${r.achievement}`.toLowerCase()) && !items.has(r.item.toLowerCase()));
}
export const carried = (r: Reward, year: number): RewardChange => ({ now: { ...r, year, date: null } });

function RewardForm({ x, state, year, targets, onDone, onRemoved }: { x: TargetData; state: RewardState | null; year: number; targets: Target[]; onDone: () => void; onRemoved: (r: Reward) => void }) {
  const { saveTargets, toast } = useApp();
  const old = state?.reward;
  const [item, setItem] = useState(old?.item ?? '');
  const [cost, setCost] = useState(old?.cost != null ? String(old.cost) : '');
  const [link, setLink] = useState(old?.details ?? '');
  const [by, setBy] = useState(state?.target?.id ?? (state && !state.goal && old?.achievement ? 'words' : 'own'));
  const [words, setWords] = useState(old?.achievement ?? '');
  const [g, setG] = useState<Goal>(state?.goal ?? { measure: 'weight', dir: 'under', value: NaN, kind: 'once', days: 4, months: 6 });
  const [busy, setBusy] = useState(false);
  const m = measureOf(x.measures, g.measure);
  const kinds: TargetKind[] = isOwn(m.key) ? ['once'] : m.yes ? ['days'] : ['days', 'avg', 'once', 'hold'];
  const target = targets.find((t) => t.id === by);
  const habit = (target ?? g).kind === 'days' || (target ?? g).kind === 'avg';
  const [months, setMonths] = useState(state?.goal && (state.goal.kind === 'days' || state.goal.kind === 'avg') ? state.goal.months : 3);
  const achievement = by === 'words' ? words.trim() : target ? rewardText(x.measures, { ...target, months: habit ? months : target.months }) : Number.isFinite(g.value) || m.yes ? rewardText(x.measures, { ...g, value: m.yes ? 1 : g.value, months: habit ? months : g.months }) : '';
  const amount = cost.trim() ? Number(cost.replace(/[$,\s]/g, '')) : null;
  const wrong = !item.trim() && !achievement ? 'Give it a name or a result.' : !achievement ? 'Set the number that earns it.' : amount != null && !Number.isFinite(amount) ? "That cost isn't a number." : by === 'own' && !readGoal(x.measures, achievement) ? "The app can't check that result." : '';
  const eta = by === 'own' && Number.isFinite(g.value) && (g.kind === 'once' || g.kind === 'hold') ? pathReaches(pathOf(x, targets, g.measure), g.value, g.dir) : null;

  const run = async (changes: RewardChange[], said: string) => {
    setBusy(true);
    try { await saveTargets([], changes); toast(said); onDone(); return true; } catch (e) { toast(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  };
  const save = () => run([{ was: old, now: { ...(old ?? blank(year)), item: item.trim(), cost: amount, details: link.trim(), achievement } }], 'Reward saved');
  const groups = [...new Set(x.measures.map((k) => k.group))];
  return (
    <div class="tg-edit">
      <div class="tg-form">
        <label class="field" style={{ flex: '2 1 180px' }}>Reward<input type="text" value={item} placeholder="What you'd get" onInput={(e) => setItem((e.target as HTMLInputElement).value)} /></label>
        <label class="field">Cost<input type="text" inputMode="decimal" value={cost} placeholder="$" onInput={(e) => setCost((e.target as HTMLInputElement).value)} /></label>
      </div>
      <label class="field">Link or note<input type="text" value={link} onInput={(e) => setLink((e.target as HTMLInputElement).value)} /></label>
      <label class="field">Earned for
        <select value={by} onChange={(e) => setBy((e.target as HTMLSelectElement).value)}>
          <option value="own">A result of its own, set below</option>
          <option value="words">Something you judge yourself</option>
          {targets.length > 0 && <optgroup label="One of your targets">{targets.map((t) => <option key={t.id} value={t.id}>{targetText(x, t)}</option>)}</optgroup>}
        </select>
      </label>
      {by === 'words' && <label class="field">In your words<input type="text" value={words} onInput={(e) => setWords((e.target as HTMLInputElement).value)} placeholder="e.g. Run a half marathon" /></label>}
      {by === 'own' && (
        <div class="tg-form">
          <label class="field" style={{ flex: '2 1 180px' }}>Measure
            <select value={g.measure} onChange={(e) => { const k = measureOf(x.measures, (e.target as HTMLSelectElement).value); setG({ ...g, measure: k.key, dir: k.dir, value: k.start, kind: k.yes ? 'days' : g.kind }); }}>
              {isOwn(g.measure) && <option value={g.measure}>{m.label}</option>}
              {groups.map((k) => <optgroup key={k} label={k}>{x.measures.filter((q) => q.group === k).map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}</optgroup>)}
            </select>
          </label>
          {kinds.length > 1 && <label class="field">How<select value={g.kind} onChange={(e) => setG({ ...g, kind: (e.target as HTMLSelectElement).value as TargetKind })}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>}
          {!m.yes && !isOwn(m.key) && m.key !== 'oura.bedEve' && <label class="field">Direction<select value={g.dir} onChange={(e) => setG({ ...g, dir: (e.target as HTMLSelectElement).value as Goal['dir'] })}><option value="under">Under</option><option value="over">At least</option></select></label>}
          <ValueField m={m} value={g.value} onChange={(value) => setG({ ...g, value })} />
          {g.kind === 'days' && <label class="field">Days a week<input type="number" min="1" max="7" value={g.days} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 7) setG({ ...g, days: n }); }} /></label>}
          {g.kind === 'hold' && <label class="field">For (months)<input type="number" min="1" max="36" value={g.months} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 36) setG({ ...g, months: n }); }} /></label>}
        </div>
      )}
      {by !== 'words' && habit && <label class="field">Kept for (months in a row, met or close)<input type="number" min="1" max="12" value={months} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 12) setMonths(n); }} /></label>}
      {by === 'own' && eta && <div class="tg-check good"><b>On your path</b><span>You'd get there about {dateText(g.kind === 'hold' ? plusMonths(eta, g.months) : eta)}.</span></div>}
      {wrong && (item || achievement) && <div class="small warn-ink" role="alert">{wrong}</div>}
      <div class="tg-acts">
        <button class="btn primary" type="button" disabled={busy || !!wrong} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        <button class="btn" type="button" disabled={busy} onClick={onDone}>Cancel</button>
        {old && <button class="btn quiet" type="button" disabled={busy} onClick={async () => { if (await run([{ was: old }], 'Reward removed')) onRemoved(old); }}>Remove</button>}
      </div>
      {old && !old.check && <button class="btn quiet" type="button" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => run([{ was: old, now: { ...old, ...earned(x, state!) } }], 'Marked as earned')}>I've earned it</button>}
    </div>
  );
}

/** What goes in Check and Date: the figure that earned it, and the day. */
function earned(x: TargetData, s: RewardState): Pick<Reward, 'check' | 'date'> {
  const on = s.earnedOn ?? x.today;
  const v = s.goal && s.goal.kind !== 'days' && !isOwn(s.goal.measure) ? lastLevel(x, s.goal.measure, on) : null;
  return { check: v != null ? numberText({ ...measureFor(x, s.goal!), unit: '' }, v, 2) : 'Yes', date: on };
}

export function Rewards({ x, year, states, targets }: { x: TargetData; year: number; states: RewardState[]; targets: Target[] }) {
  const { model, saveTargets, toast } = useApp();
  const [edit, setEdit] = useState<number | 'new' | null>(null);
  const [gone, setGone] = useState<Reward | null>(null);
  const [busy, setBusy] = useState(false);
  const bring = leftFrom(model?.rewards ?? [], year);
  const run = async (changes: RewardChange[], said: string) => {
    setBusy(true);
    try { await saveTargets([], changes); toast(said); return true; } catch (e) { toast(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  };
  const open = states.filter((s) => !s.reward.check);
  const ready = open.filter((s) => s.earnedOn);
  const named = open.filter((s) => !s.earnedOn && s.reward.item);
  const soon = (s: RewardState) => s.eta ?? '9999';
  const way = named.filter((s) => s.eta || s.target).sort((a, b) => (soon(a) < soon(b) ? -1 : soon(a) > soon(b) ? 1 : 0));
  const later = named.filter((s) => !s.eta && !s.target);
  const bare = open.filter((s) => !s.earnedOn && !s.reward.item);
  const got = states.filter((s) => s.reward.check);
  const total = way.reduce((a, s) => a + (s.reward.cost ?? 0), 0);

  const row = (s: RewardState) => {
    const r = s.reward;
    if (edit === r.row) return <RewardForm key={r.row} x={x} state={s} year={year} targets={targets} onDone={() => setEdit(null)} onRemoved={setGone} />;
    const link = /^https:\/\//.test(r.details) ? r.details : null;
    const what = s.goal ? goalText(measureFor(x, s.goal), s.goal) : r.achievement;
    return (
      <div key={r.row} class="tg-row">
        <div class="between"><b>{r.item || 'No reward picked yet'}</b><span class="small muted">{money(r.cost)}</span></div>
        <div class="between small"><span class="muted">{what}{s.goal && (s.goal.kind === 'days' || s.goal.kind === 'avg') ? `, kept for ${s.goal.months} months` : ''}</span>{s.eta && !s.earnedOn && <span>about {dateText(s.eta)} on your path</span>}{s.earnedOn && <span class="good">Reached {shortDate(s.earnedOn)}</span>}{r.check && <span class="good">Earned{r.date ? ` ${dateText(r.date)}` : ''}</span>}</div>
        <div class="tg-acts">
          {s.earnedOn && !r.check && <button class="btn small-btn primary" type="button" disabled={busy} onClick={() => run([{ was: r, now: { ...r, ...earned(x, s) } }], 'Marked as earned')}>Mark as earned</button>}
          <button class="btn small-btn" type="button" onClick={() => setEdit(r.row)}>{r.item ? 'Change' : 'Pick a reward'}</button>
          {link && <a class="btn small-btn quiet" href={link} target="_blank" rel="noreferrer">Link ›</a>}
        </div>
      </div>
    );
  };
  const part = (title: string, list: RewardState[], note?: string) => list.length > 0 && (
    <section class="card"><div class="between"><h2>{title}</h2><span class="small muted">{note}</span></div><div style={{ marginTop: '8px' }}>{list.map(row)}</div></section>
  );
  return (
    <div class="stack" style={{ gap: '14px' }}>
      {gone && <div class="banner between" role="status"><span>{gone.item || gone.achievement} removed.</span><button class="btn small-btn" type="button" disabled={busy} onClick={async () => { const { row: _, ...r } = gone; if (await run([{ now: r }], 'Put back')) setGone(null); }}>Undo</button></div>}
      {bring.length > 0 && (
        <div class="banner between"><span><b>{bring.length} rewards from {year - 1} aren't earned yet.</b> Bring them into {year}? {year - 1} stays as it is.</span><button class="btn" type="button" disabled={busy} onClick={() => run(bring.map((r) => carried(r, year)), 'Brought along')}>{busy ? 'Saving…' : 'Bring them'}</button></div>
      )}
      {edit === 'new' ? <RewardForm x={x} state={null} year={year} targets={targets} onDone={() => setEdit(null)} onRemoved={setGone} /> : <button class="btn primary" type="button" style={{ alignSelf: 'flex-start' }} onClick={() => setEdit('new')}>Add a reward</button>}
      <div class="tg-cols">
        <div class="stack">{part('Ready to get', ready)}{part('On your way', way, total ? `${money(total)} in all` : undefined)}{part('Earned', got)}</div>
        <div class="stack">{part('Further away', later)}{part('Results without a reward', bare)}</div>
      </div>
      {!states.length && !bring.length && <div class="card muted">No rewards for {year} yet.</div>}
      <div class="small muted">Kept in your {model?.settings.tabs.rewards} tab, in the block for {year}.</div>
    </div>
  );
}
