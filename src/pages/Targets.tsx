import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isOwn, type Target } from '../data/targets';
import { StatusBar } from '../ui/StatusBar';
import { dateText, daysNeeded, checksFor, currentTargets, doneBy, holdFor, judge, lastLevel, measureFor, problemsFor, rate, reachedOn, rewardStates, targetData, targetStart, targetText, weekBars, type RewardState, type TargetData } from '../calc/targets';
import { levelText, measureOf, numberText, type TargetMeasure } from '../calc/targetMeasures';
import { addDays, daysBetween } from '../data/dates';
import { shortDate } from '../ui/format';
import { PathChart, WeekBars } from './targets/charts';
import { Editor, newDraft, rewardName } from './targets/Editor';
import { Rewards } from './targets/Rewards';
import { Review, TONE } from './targets/Review';
import { NextYear } from './targets/NextYear';
import { NewScale } from './targets/NewScale';

// Targets: what you aim for this year, how it's going, what looks wrong with
// it, your rewards, and looking back month by month. Each year has its own.

const TABS = [['now', 'Targets'], ['set', 'Set'], ['rewards', 'Rewards'], ['review', 'Review']] as const;

function Gift({ states, t }: { states: RewardState[]; t: Target }) {
  const mine = states.filter((s) => s.target?.id === t.id && s.reward.item);
  return mine.length ? <div class="tg-gift">Reward: {mine.map((s) => rewardName(s.reward)).join(', ')}</div> : null;
}

export function TargetsPage({ sub }: { sub?: string }) {
  const { model } = useApp();
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const tab = TABS.some(([k]) => k === sub) ? sub! : 'now';
  const [picked, setPicked] = useState<number | null>(null);
  const [draft, setDraft] = useState<Target | null>(null);
  const [starting, setStarting] = useState(false);
  const x = useMemo(() => (model ? targetData(model, today) : null), [model, today]);
  if (!model || !x) return <div class="page"><h1>Targets</h1><StatusBar /><div class="card muted">Loading…</div></div>;
  const has = (y: number) => model.targets.some((t) => t.year === y);
  const years = [...new Set([thisYear, ...model.targets.map((t) => t.year), ...model.rewards.map((r) => r.year).filter((y) => y > thisYear)])].sort();
  // In December next year's targets are the ones to look at, when this year never had any.
  const year = picked ?? (!has(thisYear) && (has(thisYear + 1) || today.slice(5, 7) === '12') ? thisYear + 1 : thisYear);
  if (!years.includes(year)) years.push(year);
  const targets = currentTargets(model, year, today);
  const states = rewardStates(x, model.rewards.filter((r) => r.year === year), targets);
  const last = Math.max(...years.filter(has), 0);
  const go = (k: string) => { location.hash = k === 'now' ? '#/targets' : `#/targets/${k}`; };
  const edit = (t: Target) => { setDraft(t); go('set'); };
  return (
    <div class="page" style={{ maxWidth: '1100px' }}>
      <div class="between" style={{ flexWrap: 'wrap' }}>
        <h1>Targets for {year}</h1>
        <div class="row wrap">
          {years.length > 1 && <div class="seg" role="group" aria-label="Year">{years.map((y) => <button key={y} type="button" aria-pressed={y === year && !starting ? 'true' : 'false'} onClick={() => { setPicked(y); setStarting(false); setDraft(null); }}>{y}</button>)}</div>}
          {!starting && last > 0 && last === year && last <= thisYear && <button class={`btn small-btn${today.slice(5, 7) === '12' || last < thisYear ? ' primary' : ' quiet'}`} type="button" onClick={() => setStarting(true)}>Start {last + 1}</button>}
        </div>
      </div>
      <StatusBar />
      {starting ? <NextYear key={year} x={x} year={year} onDone={(y) => { setPicked(y); setStarting(false); }} /> : (
        <>
          <div class="seg wide" role="group" aria-label="Part of the page" style={{ maxWidth: '520px' }}>
            {TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={k === tab ? 'true' : 'false'} onClick={() => { setDraft(null); go(k); }}>{label}</button>)}
          </div>
          {tab === 'now' && <Now x={x} year={year} targets={targets} states={states} onEdit={edit} />}
          {tab === 'set' && <SetTab x={x} year={year} targets={targets} states={states} draft={draft} setDraft={setDraft} />}
          {tab === 'rewards' && <Rewards key={year} x={x} year={year} states={states} targets={targets} />}
          {tab === 'review' && <Review key={year} x={x} year={year} onEdit={edit} />}
        </>
      )}
    </div>
  );
}

// ---------- how it's going ----------

function Now({ x, year, targets, states, onEdit }: { x: TargetData; year: number; targets: Target[]; states: RewardState[]; onEdit: (t: Target) => void }) {
  if (!targets.length) return (
    <div class="card stack">
      <b>No targets for {year} yet.</b>
      <span>Set a few numbers to aim for: a weight by a date, nights of good sleep, low-carb days, or anything else you track. You see your own history while you pick them.</span>
      <a class="btn primary" style={{ alignSelf: 'flex-start' }} href="#/targets/set">Set your first target</a>
    </div>
  );
  const problems = problemsFor(x, targets);
  const steps = targets.filter((t) => t.kind === 'once');
  const holds = targets.filter((t) => t.kind === 'hold');
  const habits = targets.filter((t) => t.kind === 'days' || t.kind === 'avg');
  // Each measure with steps by a date gets its own path.
  const paths = [...new Set(steps.filter((t) => t.by && !isOwn(t.measure)).map((t) => t.measure))];
  const early = x.today < `${year}-01-01`;
  return (
    <>
      {early && <div class="banner">{year} starts in {daysBetween(x.today, `${year}-01-01`)} days. Until then this shows where you'd start from.</div>}
      <div class="tg-cols">
        <div class="stack">
          {paths.map((k) => {
            const now = lastLevel(x, k, x.today);
            const m = measureOf(x.measures, k);
            return (
              <section key={k} class="card">
                <div class="between"><h2>{m.label}</h2></div>
                {now != null && <div class="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}><span class="big">{numberText(m, now, m.dp)}</span><span class="small muted">{m.smooth ? 'average of the last 7 days' : 'latest'}</span></div>}
                <PathChart x={x} targets={targets} measure={k} />
              </section>
            );
          })}
          {steps.length > 0 && <section class="card"><h2>Steps on the way</h2><div style={{ marginTop: '8px' }}>{steps.map((t) => <StepRow key={t.id} x={x} t={t} targets={targets} states={states} />)}</div></section>}
          {holds.length > 0 && <section class="card"><h2>Holding a level</h2><div style={{ marginTop: '8px' }}>{holds.map((t) => <HoldRow key={t.id} x={x} t={t} states={states} />)}</div><div class="small muted" style={{ marginTop: '10px' }}>A hold goes by your 7-day average, so one heavy morning changes nothing. If the average slips over, the count pauses and picks up again. It only starts again after 2 full weeks over.</div></section>}
        </div>
        <div class="stack">
          {problems.length > 0 && (
            <section class="card stack">
              <h2>Things to look at</h2>
              {problems.map((p) => {
                const t = targets.find((o) => o.id === p.targetId);
                return (
                  <div key={p.key} class={`tg-check ${p.tone}`}>
                    <b>{p.title}</b><span>{p.text}</span>
                    {p.add ? <button class="btn small-btn" type="button" onClick={() => onEdit({ ...newDraft(x, measureOf(x.measures, p.add!.measure!), year), ...p.add })}>Hold it</button>
                      : t && /^(fast|behind)/.test(p.key) && <button class="btn small-btn" type="button" onClick={() => onEdit(t)}>Change the target</button>}
                  </div>
                );
              })}
            </section>
          )}
          {habits.length > 0 && <section class="card"><h2>Habits</h2><div class="small muted">Days met each week. The dashed line is your target, and fainter weeks are from before it.</div><div style={{ marginTop: '8px' }}>{habits.map((t) => <HabitRow key={t.id} x={x} t={t} targets={targets} states={states} />)}</div></section>}
        </div>
      </div>
    </>
  );
}

function StepRow({ x, t, targets, states }: { x: TargetData; t: Target; targets: Target[]; states: RewardState[] }) {
  const { saveTargets, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const m = measureFor(x, t);
  if (isOwn(t.measure)) {
    const n = doneBy(t, x.today);
    const save = async (done: string[]) => {
      setBusy(true);
      try { const { row: _, ...rest } = t; await saveTargets([{ target: { ...rest, done }, what: targetText(x, t) }]); } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    };
    return (
      <div class="tg-row">
        <div class="between"><b>{targetText(x, t)}</b><span class="small muted">{t.by && `by ${dateText(t.by)}`}</span></div>
        <div class="progress"><div style={{ width: `${Math.min(100, (n / t.value) * 100)}%` }} /></div>
        <div class="between small"><span class="muted">{n} of {t.value}{t.done.length ? `, last on ${shortDate([...t.done].sort().pop())}` : ''}</span>
          <span class="tg-acts">{t.done.length > 0 && <button class="btn small-btn quiet" type="button" disabled={busy} onClick={() => save([...t.done].sort().slice(0, -1))}>Undo one</button>}<button class="btn small-btn" type="button" disabled={busy} onClick={() => save([...t.done, x.today])}>{busy ? 'Saving…' : 'One more done'}</button></span></div>
        <Gift states={states} t={t} />
      </div>
    );
  }
  const now = lastLevel(x, t.measure, x.today, 30);
  const there = reachedOn(x, t, targetStart(x, t), x.today);
  const [check] = there ? [] : checksFor(x, t, targets.filter((o) => o.id !== t.id));
  const h = x.model.settings.heightM;
  return (
    <div class="tg-row">
      <div class="between"><b>{levelText(m, t)}</b><span class="small muted">{there ? <span class="good" style={{ fontWeight: 600 }}>Reached {dateText(there)}</span> : t.by ? `by ${dateText(t.by)}` : ''}</span></div>
      {!there && <div class="between small muted"><span>{now != null ? `${numberText(m, Math.abs(now - t.value), m.dp)} from today` : 'Nothing recorded lately'}{t.measure === 'weight' && h ? ` · BMI ${(t.value / h ** 2).toFixed(1)}` : ''}</span>{check && (check.tone === 'bad' || check.tone === 'warn') && <span class={check.tone === 'bad' ? 'bad' : 'warn-ink'}>{check.title}</span>}{check?.tone === 'good' && t.measure === 'weight' && <span>{check.text.split('.').slice(0, 2).join('.')}</span>}</div>}
      <Gift states={states} t={t} />
    </div>
  );
}

function HoldRow({ x, t, states }: { x: TargetData; t: Target; states: RewardState[] }) {
  const h = holdFor(x, t);
  const m = measureFor(x, t);
  const reward = states.find((s) => s.target?.id === t.id);
  const now = lastLevel(x, t.measure, x.today);
  const room = now == null ? null : t.dir === 'under' ? t.value - now : now - t.value;
  const pill = h.state === 'done' ? ['good', 'Done'] : h.state === 'paused' ? ['warn', 'Paused'] : h.state === 'counting' ? [room != null && room < t.value * 0.005 ? 'warn' : 'good', room != null ? `${numberText(m, Math.max(0, room), m.dp)} to spare` : 'Counting'] : ['', 'Not started'];
  return (
    <div class="tg-row">
      <div class="between"><b>{targetText(x, t)}</b><span class={`status-pill ${pill[0]}`}>{pill[1]}</span></div>
      {h.since ? (
        <>
          <div class="progress"><div style={{ width: `${(h.counted / Math.max(1, h.total)) * 100}%` }} /></div>
          <div class="between small muted"><span>Day {h.counted} of {h.total}, since {dateText(h.since)}{h.pauses.length ? `, ${h.pauses.length} days paused` : ''}</span><span>{h.state === 'done' ? `done ${dateText(h.end!)}` : `done ${dateText(h.end!)} if it goes on`}</span></div>
        </>
      ) : <div class="small muted">Starts the day your average gets there{reward?.eta ? `. On your path it would be done about ${dateText(reward.eta)}` : ''}.</div>}
      <Gift states={states} t={t} />
    </div>
  );
}

function HabitRow({ x, t, targets, states }: { x: TargetData; t: Target; targets: Target[]; states: RewardState[] }) {
  const m = measureFor(x, t);
  const started = targetStart(x, t) <= x.today;
  const from = addDays(x.today, -27);
  // Before it starts, the last 4 weeks say how far off you are.
  const v = judge(x, started ? t : { ...t, from }, targets, { from: started && targetStart(x, t) > from ? targetStart(x, t) : from, to: x.today });
  const r = t.kind === 'days' ? rate(x, t, from, x.today) : null;
  const need = daysNeeded(t, x.today);
  const word = v.status === 'met' ? 'On track' : v.status === 'close' ? 'Close' : v.status === 'missed' ? (r != null && need - r > 2.5 ? 'Far behind' : 'Behind') : v.status === 'unsure' ? 'Not sure' : 'Just started';
  return (
    <div class="tg-row">
      <div class="between"><b>{targetText(x, t)}</b><span class={`status-pill ${TONE[v.status]}`}>{word}</span></div>
      {t.kind === 'days' && <WeekBars bars={weekBars(x, t, x.today, 13)} night={m.night} />}
      <div class="between small muted"><span>{v.figure ? `${v.figure}, last 4 weeks` : v.note}</span>{t.steps.length > 0 && need !== t.days && <span>{need} for now, then up to {t.days}</span>}</div>
      <Gift states={states} t={t} />
    </div>
  );
}

// ---------- setting them ----------

/** What goes well with a weight target, offered while it isn't set. */
const IDEAS = ['weight', 'oura.sleepHours', 'oura.bedEve', 'food.netCarbs', 'ketosis', 'protein', 'strength'];

function SetTab({ x, year, targets, states, draft, setDraft }: { x: TargetData; year: number; targets: Target[]; states: RewardState[]; draft: Target | null; setDraft: (t: Target | null) => void }) {
  const { model } = useApp();
  const [find, setFind] = useState('');
  const [own, setOwn] = useState('');
  const start = (m: TargetMeasure) => setDraft(newDraft(x, m, year));
  const ideas = IDEAS.filter((k) => !targets.some((t) => t.measure === k)).map((k) => measureOf(x.measures, k));
  const show = x.measures.filter((m) => `${m.label} ${m.group}`.toLowerCase().includes(find.trim().toLowerCase()));
  const groups = [...new Set(show.map((m) => m.group))];
  const editor = (t: Target) => <Editor key={t.id || `${t.measure}${t.kind}`} x={x} start={t} others={targets.filter((o) => o.id !== t.id)} rewards={states} onDone={() => setDraft(null)} />;
  const chip = (m: TargetMeasure) => <button key={m.key} type="button" class="chip" onClick={() => start(m)}>{m.label}</button>;
  return (
    <div class="tg-cols">
      <div class="stack">
        <section class="card stack">
          <h2>Add a target</h2>
          {draft && !draft.id ? editor(draft) : (
            <>
              {ideas.length > 0 && <><div class="section-label">Good to start with</div><div class="chips">{ideas.map(chip)}</div></>}
              <label class="field">Or pick anything you track<input type="search" value={find} placeholder="e.g. steps, mood, alcohol" onInput={(e) => setFind((e.target as HTMLInputElement).value)} /></label>
              {groups.map((g) => (
                <details key={g + (find ? '1' : '0')} open={!!find.trim()}>
                  <summary class="small" style={{ cursor: 'pointer', fontWeight: 600, minHeight: '32px' }}>{g}</summary>
                  <div class="chips">{show.filter((m) => m.group === g).map(chip)}</div>
                </details>
              ))}
              {!groups.length && <div class="small muted">Nothing you track matches.</div>}
              <div class="tg-form">
                <label class="field">Something else, ticked by you<input type="text" value={own} placeholder="e.g. Books read" onInput={(e) => setOwn((e.target as HTMLInputElement).value)} /></label>
                <button class="btn" type="button" disabled={!own.trim()} onClick={() => { start(measureOf([], `own:${own.trim()}`)); setOwn(''); }}>Set it</button>
              </div>
            </>
          )}
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <h2>Your targets for {year}</h2>
          <div style={{ marginTop: '8px' }}>
            {targets.map((t) => (draft?.id === t.id ? <div key={t.id} class="tg-row">{editor(draft)}</div> : (
              <div key={t.id} class="tg-row">
                <div class="between" style={{ flexWrap: 'nowrap' }}>
                  <div style={{ minWidth: 0 }}><b>{targetText(x, t)}</b>{t.by && <div class="small muted">by {dateText(t.by)}</div>}{t.steps.length > 0 && <div class="small muted">Steps up: {t.steps.map((s) => `${s.days} from ${shortDate(s.from)}`).join(', ')}</div>}<Gift states={states} t={t} /></div>
                  <button class="btn small-btn" type="button" style={{ flex: 'none' }} onClick={() => setDraft(t)}>Change</button>
                </div>
              </div>
            )))}
            {!targets.length && <div class="muted">None yet.</div>}
          </div>
        </section>
        {model && targets.length > 0 && <NewScale x={x} />}
      </div>
    </div>
  );
}
