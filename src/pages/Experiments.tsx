import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { suppHabitNames } from '../data/store';
import { RULE_LABELS, type Rule } from '../data/tests';
import { SCHEDULE_LABEL, newExperimentId, type Experiment, type Schedule } from '../data/experiments';
import { tagsFrom } from '../data/checkins';
import { timeGroups } from '../data/timeSpent';
import { OUTCOMES, sourceOptions, valueProblem } from '../calc/testEngine';
import { habitOn, prepare } from '../calc/findings';
import { endOf, planOn, progress, readExperiment, type ExperimentRead } from '../calc/experiments';
import { pct, sizeText } from '../calc/effect';
import { shortDate } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { GROUP_LABEL } from './Findings';

// Planned experiments: switch one habit on and off on a schedule the app
// sets, follow it on Today, and read what changed. Shown in the app only.

const isRunning = (e: Experiment, today: string) => !/done|stopped/i.test(e.status) && e.start <= today && endOf(e) >= today;
const isPlanned = (e: Experiment, today: string) => !/done|stopped/i.test(e.status) && e.start > today;

/** On Today: what the plan says for today, for each running experiment. */
export function ExperimentTodayCard({ model }: { model: Model }) {
  const today = todayIso();
  const running = model.experiments.filter((e) => isRunning(e, today));
  if (!running.length) return null;
  return (
    <div class="card stack">
      <div class="section-label">Experiment{running.length > 1 ? 's' : ''}</div>
      {running.map((e) => {
        const p = progress(e, model.byDate, today);
        const on = p.today;
        const mismatch = p.doneToday != null && on != null && p.doneToday !== on;
        return (
          <a key={e.id} href={`#/tests/exp~${e.id}`} class="stack" style={{ color: 'inherit', gap: '4px' }}>
            <div class="between"><b>{e.name}</b><span class={`status-pill ${on ? 'strong' : ''}`}>{on ? 'On day' : 'Off day'}</span></div>
            <div>{on ? `Today: ${e.habitName.toLowerCase()}.` : `Today: no ${e.habitName.toLowerCase()}.`}</div>
            <div class="small muted">Day {Math.min(p.days + 1, p.total)} of {p.total} · followed {p.followed} of {p.followed + p.missed} logged days{mismatch ? ' · today\'s log doesn\'t match the plan yet' : ''}</div>
          </a>
        );
      })}
    </div>
  );
}

/** The Experiments section of the Tests page. */
export function ExperimentsTab() {
  const { model } = useApp();
  const today = todayIso();
  if (!model) return null;
  const xs = model.experiments;
  const groups: [string, Experiment[]][] = [
    ['Running', xs.filter((e) => isRunning(e, today))],
    ['Planned', xs.filter((e) => isPlanned(e, today))],
    ['Finished', xs.filter((e) => !isRunning(e, today) && !isPlanned(e, today))],
  ];
  return (
    <div class="stack">
      <div class="between">
        <div class="small muted" style={{ flex: 1 }}>Switch one habit on and off on a schedule, so the days with and without it are alike in everything else. Today shows what to do each day.</div>
        <a class="btn primary" href="#/tests/exp-new"><IconPlus />Plan one</a>
      </div>
      {!xs.length && <div class="card muted">No experiments yet. Plan one here, or from any finding that's still building.</div>}
      {groups.map(([title, list]) => list.length > 0 && (
        <div class="stack" key={title}>
          <div class="section-label">{title} ({list.length})</div>
          {list.map((e) => {
            const p = progress(e, model.byDate, today);
            return (
              <a key={e.id} class="card stack" href={`#/tests/exp~${e.id}`} style={{ color: 'inherit', gap: '4px' }}>
                <b>{e.name}</b>
                <div class="small muted">{SCHEDULE_LABEL[e.schedule]} · {shortDate(e.start)} to {shortDate(endOf(e))} · {e.outcomes.map((o) => OUTCOMES.find((x) => x.id === o)?.label ?? o).join(', ')}</div>
                {p.days > 0 && <div class="small">Followed {p.followed} of {p.followed + p.missed} logged days · {p.onDays} with, {p.offDays} without</div>}
              </a>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Calendar({ e, model }: { e: Experiment; model: Model }) {
  const today = todayIso();
  const days: string[] = [];
  for (let d = e.start; d <= endOf(e); d = addDays(d, 1)) days.push(d);
  return (
    <div class="exp-cal" role="img" aria-label="Plan by day: filled is an on day, a tick is a day that matched the plan">
      {days.map((d) => {
        const on = planOn(e, d);
        const did = d < today ? habitOn(model.byDate.get(d), e.source, e.rule, e.value) : null;
        const mark = did == null ? '' : did === on ? '✓' : '✗';
        return <span key={d} class={`exp-day${on ? ' on' : ''}${d === today ? ' today' : ''}`} title={`${shortDate(d)}: ${on ? 'on' : 'off'}${mark ? (mark === '✓' ? ', followed' : ', not followed') : ''}`}>{mark || Number(d.slice(8))}</span>;
      })}
    </div>
  );
}

function ReadLine({ r }: { r: ExperimentRead }) {
  const o = OUTCOMES.find((x) => x.id === r.outcome);
  const label = o?.label ?? r.outcome;
  const e = r.effect;
  if (!e || !r.own || r.own.test < 3 || r.own.other < 3) {
    return <li><span style={{ flex: 1 }}>{label}</span><span class="muted">needs a few more days each way</span></li>;
  }
  const better = e.better === 'higher' ? (r.own.gap ?? 0) > 0 : (r.own.gap ?? 0) < 0;
  return (
    <li class="stack" style={{ gap: '2px', alignItems: 'stretch' }}>
      <div class="between"><b>{label}</b><span class={`status-pill ${e.group === 'confirmed' ? 'strong' : e.group === 'building' ? 'warn' : ''}`}>{e.group ? (e.group === 'confirmed' ? (e.helps ? 'Helps' : 'Worse') : GROUP_LABEL[e.group]) : 'Not clear yet'}</span></div>
      <div class="small">During the experiment: {sizeText(r.own.gap, e.unit)} on days with it ({r.own.test} days) vs without ({r.own.other}), {better ? 'better' : 'worse'}.</div>
      {e.group !== 'focus' && <div class="small muted">With your history: {pct(e.sure)} sure there's a difference, {pct(e.pNotice)} sure it's at least {sizeText(e.notice, e.unit).replace(/^[+−]/, '')}.</div>}
    </li>
  );
}

export function ExperimentDetail({ id }: { id: string }) {
  const { model, saveExperiment, toast } = useApp();
  const today = todayIso();
  const e = model?.experiments.find((x) => x.id === id);
  const reads = useMemo(() => (model && e ? readExperiment(e, prepare(model.testByDate, today, e.outcomes, model.settings.raw), today) : []), [model, e, today]);
  const [busy, setBusy] = useState(false);
  if (!model) return null;
  if (!e) return <div class="page"><a href="#/tests?experiments">‹ Experiments</a><div class="card muted">That experiment isn't there any more.</div></div>;
  const p = progress(e, model.byDate, today);
  const setStatus = async (status: string) => {
    setBusy(true);
    try {
      await saveExperiment({ ...e, status });
      toast(status === 'Running' ? 'Experiment restarted' : `Experiment marked ${status.toLowerCase()}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <a href="#/tests?experiments" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Experiments</a>
      <h1>{e.name}</h1>
      <div class="card stack">
        <div class="small muted">{SCHEDULE_LABEL[e.schedule]} · {shortDate(e.start)} to {shortDate(endOf(e))} ({e.weeks} weeks) · {e.status}</div>
        {p.today != null && !p.finished && <div><b>Today:</b> {p.today ? e.habitName.toLowerCase() : `no ${e.habitName.toLowerCase()}`}.</div>}
        <Calendar e={e} model={model} />
        <div class="small">Followed {p.followed} of {p.followed + p.missed} logged days{p.unknown ? `, ${p.unknown} not logged` : ''}. Days count by what you actually did, so a missed day still helps.</div>
      </div>
      <div class="card stack">
        <div class="section-label">What changed</div>
        <ul class="plain week-lines">{reads.map((r) => <ReadLine key={r.outcome} r={r} />)}</ul>
        <div class="small muted">The experiment's weeks are read as their own period and pooled with your history, the same way Findings work.</div>
      </div>
      <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
        {!/done|stopped/i.test(e.status) && <button class="btn" type="button" disabled={busy} onClick={() => setStatus('Stopped')}>Stop early</button>}
        {!/done/i.test(e.status) && <button class="btn" type="button" disabled={busy} onClick={() => setStatus('Done')}>Mark done</button>}
        {/done|stopped/i.test(e.status) && <button class="btn" type="button" disabled={busy} onClick={() => setStatus('Running')}>Restart</button>}
      </div>
    </div>
  );
}

const rulesFor = (kind: string | undefined): Rule[] => (kind === 'flag' ? ['marked'] : kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked']);

export function ExperimentNew() {
  const { model, saveExperiment, toast } = useApp();
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const today = todayIso();
  const sources = useMemo(() => sourceOptions(model ? suppHabitNames(model) : [], tagsFrom(model?.settings.checkinTags), timeGroups(model?.timeSpent ?? [])), [model]);
  const [f, setF] = useState({
    name: q.get('name') ?? '',
    source: q.get('source') ?? sources[0]?.id ?? '',
    rule: (q.get('rule') || 'marked') as Rule,
    value: q.get('value') ?? '',
    habitName: q.get('name') ?? '',
    out1: q.get('outcome') ?? 'sleep_score_night',
    out2: '',
    schedule: 'weeks' as Schedule,
    weeks: '6',
    start: addDays(today, 1),
  });
  const [busy, setBusy] = useState(false);
  if (!model) return null;
  const src = sources.find((s) => s.id === f.source);
  const rules = rulesFor(src?.kind);
  const rule = rules.includes(f.rule) ? f.rule : rules[0];
  const set = (k: keyof typeof f) => (ev: Event) => setF({ ...f, [k]: (ev.target as HTMLInputElement).value });
  const running = model.experiments.filter((e) => isRunning(e, today) || isPlanned(e, today));
  const preview = Array.from({ length: 14 }, (_, i) => addDays(f.start, i));
  const draft = { id: 'preview', start: f.start, weeks: Number(f.weeks) || 6, schedule: f.schedule };
  const save = async () => {
    const wrong = valueProblem(rule, f.value);
    if (wrong) return toast(wrong);
    const habitName = f.habitName.trim() || src?.label || f.source;
    setBusy(true);
    try {
      const id = newExperimentId(model.experiments);
      await saveExperiment({
        id, name: f.name.trim() || `${habitName}: does it change ${(OUTCOMES.find((o) => o.id === f.out1)?.label ?? f.out1).toLowerCase()}?`,
        source: f.source, rule, value: rule === 'marked' ? '' : f.value, habitName,
        outcomes: [f.out1, f.out2].filter(Boolean), schedule: f.schedule, start: f.start, weeks: Number(f.weeks) || 6, status: 'Running', note: '',
      });
      toast('Experiment saved. Today shows what to do each day.');
      location.hash = `#/tests/exp~${id}`;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <a href="#/tests?experiments" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Experiments</a>
      <h1>Plan an experiment</h1>
      {running.length > 0 && <div class="alert"><b>One at a time works best</b><p>{running.map((e) => e.name).join(', ')} is already planned or running. Two changes at once make both harder to read.</p></div>}
      <div class="card stack">
        <div class="section-label">1. The habit you'll switch on and off</div>
        <div class="form-grid">
          <label class="field">Data<select value={f.source} onChange={(ev) => setF({ ...f, source: (ev.target as HTMLSelectElement).value, rule: '' as Rule })}>{sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label class="field">Rule<select value={rule} onChange={set('rule')}>{rules.map((r) => <option key={r} value={r}>{RULE_LABELS[r]}</option>)}</select></label>
          {rule !== 'marked' && <label class="field" style={{ gridColumn: '1 / -1' }}>{rule.endsWith('time') ? 'Time (HH:MM)' : 'Value'}<input value={f.value} onInput={set('value')} inputMode={rule.endsWith('time') ? 'text' : 'decimal'} /></label>}
        </div>
        <label class="field">In plain words (shown on Today)<input value={f.habitName} onInput={set('habitName')} placeholder={src?.label ?? 'e.g. Magnesium at night'} /></label>
        <div class="small muted">The app ticks each day from your normal logs, so there's nothing extra to enter.</div>
      </div>
      <div class="card stack">
        <div class="section-label">2. What should change (up to 2)</div>
        <div class="form-grid">
          <label class="field">Outcome<select value={f.out1} onChange={set('out1')}>{OUTCOMES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <label class="field">And (optional)<select value={f.out2} onChange={set('out2')}><option value="">Nothing else</option>{OUTCOMES.filter((o) => o.id !== f.out1).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
        </div>
      </div>
      <div class="card stack">
        <div class="section-label">3. Schedule</div>
        <div class="chips">{(Object.keys(SCHEDULE_LABEL) as Schedule[]).map((s) => <button key={s} type="button" class="chip" aria-pressed={f.schedule === s ? 'true' : 'false'} onClick={() => setF({ ...f, schedule: s })}>{SCHEDULE_LABEL[s]}</button>)}</div>
        <div class="small muted">{f.schedule === 'weeks' ? 'Best for things that build up over days (supplements, sleep habits).' : 'Best for things that act the same day or night (late coffee, an evening walk).'}</div>
        <div class="form-grid">
          <label class="field">Start<input type="date" value={f.start} onInput={set('start')} /></label>
          <label class="field">Weeks<select value={f.weeks} onChange={set('weeks')}>{['4', '6', '8'].map((w) => <option key={w}>{w}</option>)}</select></label>
        </div>
        <div class="small muted">First two weeks (filled = on):</div>
        <div class="exp-cal">{preview.map((d) => <span key={d} class={`exp-day${planOn(draft, d) ? ' on' : ''}`} title={shortDate(d)}>{Number(d.slice(8))}</span>)}</div>
      </div>
      <label class="field">Name (optional)<input value={f.name} onInput={set('name')} placeholder="e.g. Magnesium and sleep" /></label>
      <button class="btn primary block" type="button" disabled={busy || !f.source || !f.out1} onClick={save}>{busy ? 'Saving…' : 'Start experiment'}</button>
      <div class="small muted">Saved in the Experiments tab. It shows on Today only, no phone alerts.</div>
    </div>
  );
}
