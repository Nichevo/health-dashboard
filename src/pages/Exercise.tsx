import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, weekStart, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { StatusBar } from '../ui/StatusBar';
import { Card, Meter } from './trends/common';
import { BUILT_IN, MOVES, MUSCLES, WEEKS_TO_STEP, extraMoves, levelKey, moveInfo, parseWeights, type Area, type LevelConfig, type Muscle } from '../calc/exercises';
import { levelText, stepUp, type LevelState } from '../calc/levels';
import { WALK_MUSCLES, gapMoves, muscleDays, walkDays } from '../calc/exerciseModel';
import { BodyMap, dayShade, highlightShade } from '../ui/BodyMap';
import { MovePictures, MoveThumb } from '../ui/MovePictures';
import { shortDate } from '../ui/format';
import { TrainingLoad } from './TrainingLoad';

// The Exercise tab: today's session (log in place, timer for timed moves),
// levels that step up, and a guide with a muscle map. Today and Activity keep
// the simple numbers.

type Sub = 'session' | 'levels' | 'load' | 'guide';

const r2 = (x: number) => Math.round(x * 100) / 100;

export function ExercisePage({ sub, arg }: { sub?: string; arg?: string }) {
  const { model } = useApp();
  if (!model) return <div class="page"><h1>Exercise</h1><StatusBar /></div>;
  if (sub === 'level' && arg) return <LevelDetail model={model} k={arg} />;
  if (sub === 'timer') return <TimerPage model={model} k={arg ?? 'plank'} />;
  if (sub === 'move' && arg) return <MovePage model={model} k={arg} />;
  if (sub === 'map') return <MapPage model={model} />;
  if (sub === 'rules') return <RulesPage />;
  const tab: Sub = sub === 'levels' || sub === 'load' ? sub : sub === 'guide' ? 'guide' : 'session';
  return (
    <div class="page">
      <h1>Exercise</h1>
      <StatusBar />
      <div class="seg wide" role="group" aria-label="Exercise">
        {(['session', 'levels', 'load', 'guide'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t ? 'true' : 'false'} onClick={() => { location.hash = t === 'session' ? '#/exercise' : `#/exercise/${t}`; }}>
            {t === 'session' ? 'Session' : t === 'levels' ? 'Levels' : t === 'load' ? 'Load' : 'Guide'}
          </button>
        ))}
      </div>
      {tab === 'session' && <Session key={todayIso()} model={model} />}
      {tab === 'levels' && <Levels model={model} />}
      {tab === 'load' && <TrainingLoad model={model} />}
      {tab === 'guide' && <Guide model={model} />}
    </div>
  );
}

const strengthConfigs = (model: Model) => model.exercise.configs.filter((c) => c.key !== 'walk' && c.key !== 'steps');

// ---------- session ----------

function Session({ model }: { model: Model }) {
  const { saveLog, addExLog, toast } = useApp();
  const today = todayIso();
  const cfgs = strengthConfigs(model);
  // What was just saved counts as today's amount until the fresh copy of the
  // sheet arrives (it loads in the background), so a second tap can't add it twice.
  const [justSaved, setJustSaved] = useState<{ at: number; v: Record<string, number>; kg: Record<string, number | null> } | null>(null);
  const recent = justSaved && justSaved.at > model.snapshot.loadedAt ? justSaved : null;
  const had = (k: string) => recent && k in recent.v ? recent.v[k] : model.exercise.amounts.get(k)?.get(today)?.v ?? 0;
  // The weight to compare against: today's if one is logged, else the level's.
  const hadKg = (k: string) => recent && k in recent.kg ? recent.kg[k] : model.exercise.amounts.get(k)?.get(today)?.kg ?? model.exercise.levels.get(k)?.kg ?? null;
  // Only what you changed here is held, so amounts saved elsewhere since show up and aren't overwritten.
  const [valEdits, setValEdits] = useState<Record<string, number>>({});
  const [kgEdits, setKgEdits] = useState<Record<string, number | null>>({});
  const vals: Record<string, number> = { ...Object.fromEntries(cfgs.map((c) => [c.key, had(c.key)])), ...valEdits };
  const kgs: Record<string, number | null> = { ...Object.fromEntries(cfgs.map((c) => [c.key, hadKg(c.key)])), ...kgEdits };
  const [busy, setBusy] = useState(false);
  const week = weekStart(today);
  const strengthDays = new Set<IsoDate>();
  for (const c of cfgs) for (const d of model.exercise.amounts.get(c.key)?.keys() ?? []) if (d >= week) strengthDays.add(d);
  const kgChanged = (k: string) => (kgs[k] ?? null) !== hadKg(k);
  const changed = cfgs.filter((c) => (vals[c.key] ?? 0) !== had(c.key) || (kgChanged(c.key) && (vals[c.key] ?? 0) > 0));
  // A weight picked on a move with no reps yet has nothing to attach to.
  const kgNoReps = cfgs.filter((c) => kgChanged(c.key) && kgs[c.key] != null && (vals[c.key] ?? 0) === 0);

  const save = async () => {
    setBusy(true);
    try {
      const builtIn = changed.filter((c) => BUILT_IN.includes(c.key));
      const extra = changed.filter((c) => !BUILT_IN.includes(c.key));
      let queued = false;
      if (builtIn.length) {
        const r = await saveLog({
          date: today, fields: {}, supps: {},
          exercises: Object.fromEntries(builtIn.map((c) => [c.key, String(vals[c.key] ?? 0)])),
          targets: Object.fromEntries(builtIn.map((c) => [c.key, model.exercise.levels.get(c.key)?.level ?? 0]).filter(([, v]) => v)),
          kg: Object.fromEntries(builtIn.filter((c) => kgs[c.key] != null && (vals[c.key] ?? 0) > 0).map((c) => [c.key, kgs[c.key] as number])),
        });
        queued = r.queued;
        // Tracking only has a weight column for dumbbells: other moves keep the day's kg in the Exercise log.
        const kgRows = builtIn
          .filter((c) => kgs[c.key] != null && (vals[c.key] ?? 0) > 0 && !model.cols.exercises.find((e) => e.def.key === c.key)?.weight)
          .map((c) => ({ date: today, exercise: c.key, amount: 0, unit: c.unit, kg: kgs[c.key] as number }));
        if (kgRows.length) await addExLog(kgRows);
      }
      // Added moves: a row for the extra reps, or a weight-only row when only the weight changed.
      const extraRows = extra
        .map((c) => {
          const more = r2((vals[c.key] ?? 0) - had(c.key));
          if (more > 0) return { date: today, exercise: c.key, amount: more, unit: c.unit, kg: kgs[c.key] ?? null };
          if (more === 0 && kgChanged(c.key) && kgs[c.key] != null && (vals[c.key] ?? 0) > 0) return { date: today, exercise: c.key, amount: 0, unit: c.unit, kg: kgs[c.key] as number };
          return null;
        })
        .filter((r): r is NonNullable<typeof r> => r != null);
      if (extraRows.length) await addExLog(extraRows);
      setJustSaved({
        at: Date.now(),
        v: Object.fromEntries(changed.map((c) => [c.key, Math.max(vals[c.key] ?? 0, BUILT_IN.includes(c.key) ? 0 : had(c.key))])),
        kg: Object.fromEntries(changed.map((c) => [c.key, kgs[c.key] ?? null])),
      });
      setValEdits({});
      setKgEdits((k) => Object.fromEntries(Object.entries(k).filter(([key]) => !changed.some((c) => c.key === key))));
      toast(queued ? "Saved on this device; it's sent when you're back online" : 'Session saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const walk = model.exercise.levels.get('walk');
  const steps = model.exercise.levels.get('steps');
  const walkNow = model.exercise.amounts.get('walk')?.get(today)?.v ?? null;
  const stepsNow = model.exercise.amounts.get('steps')?.get(today)?.v ?? null;
  const tip = cfgs.find((c) => (vals[c.key] ?? 0) === 0) ?? cfgs[0];
  const tipInfo = tip && moveInfo(tip.key);

  return (
    <>
      <div class="card stack" style={{ gap: '4px' }}>
        <div class="between"><h2 style={{ margin: 0 }}>Today's session</h2><span class="small muted">strength day {strengthDays.size} of {model.settings.strengthGoodDays} this week</span></div>
        {cfgs.map((c) => {
          const lv = model.exercise.levels.get(c.key);
          const v = vals[c.key] ?? 0;
          const step = c.unit === 'min' ? 0.25 : 1;
          const hit = lv != null && v >= lv.level;
          const info = moveInfo(c.key);
          return (
            <div key={c.key} class="ex-row">
              <div class="ex-row-top">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <a href={`#/exercise/move/${c.key}`} class="ex-name">{c.name}</a>
                  <div class="small muted">level {lv ? levelText(lv.level, c, lv.kg) : '–'}</div>
                </div>
                {info?.timed && <a class="btn small-btn" href={`#/exercise/timer/${c.key}`}>Timer</a>}
                <div class="quick-row">
                  <button class="btn" type="button" aria-label={`Less ${c.name}`} onClick={() => setValEdits({ ...valEdits, [c.key]: Math.max(0, r2(v - step)) })}>−</button>
                  <div class={`quick-val${hit ? ' good' : ''}`}>{v}</div>
                  <button class="btn" type="button" aria-label={`More ${c.name}`} onClick={() => setValEdits({ ...valEdits, [c.key]: v === 0 && lv ? lv.level : r2(v + step) })}>+</button>
                </div>
              </div>
              {c.weights.length > 0 ? (
                <div class="ex-kg" role="group" aria-label={`${c.name} weight`}>
                  <span class="small muted">Weight</span>
                  <button type="button" class="chip" aria-pressed={kgs[c.key] == null ? 'true' : 'false'} onClick={() => setKgEdits({ ...kgEdits, [c.key]: null })}>None</button>
                  {c.weights.map((w) => <button key={w} type="button" class="chip" aria-pressed={kgs[c.key] === w ? 'true' : 'false'} onClick={() => setKgEdits({ ...kgEdits, [c.key]: w })}>{w} kg</button>)}
                  <a class="chip ex-kg-add" href={`#/exercise/level/${c.key}`} aria-label={`Add a weight for ${c.name}`}>+</a>
                </div>
              ) : !info?.timed && (
                <a class="small ex-kg-link" href={`#/exercise/level/${c.key}`}>+ Use a weight</a>
              )}
            </div>
          );
        })}
        {kgNoReps.length > 0 && (
          <div class="small muted" style={{ marginTop: '8px' }}>
            Add reps to {kgNoReps.map((c) => c.name).join(' and ')} to save {kgNoReps.length === 1 ? 'its' : 'their'} weight.
          </div>
        )}
        <button class="btn primary block" type="button" disabled={busy || !changed.length} onClick={save} style={{ marginTop: '8px' }}>{busy ? 'Saving…' : 'Save session'}</button>
        <div class="small muted">The first + fills in your level; then adjust. Saves to the same Actual columns as the Log.</div>
      </div>

      {(walk || steps) && (
        <Card title="Walking today" note="So far today, up to the last Oura sync.">
          <div class="stack">
            {walk && <Meter label="Walking" source="Oura" value={walkNow} target={walk.level} unit="min" />}
            {steps && <Meter label="Steps" source="Oura" value={stepsNow} target={steps.level} unit="" />}
          </div>
        </Card>
      )}

      {tipInfo && (
        <a class="card ex-tip" href={`#/exercise/move/${tipInfo.key}`}>
          <div style={{ flex: 1 }}><b>Form tip: {tipInfo.name.toLowerCase()}</b><div class="small muted">{tipInfo.cues[1] ?? tipInfo.cues[0]}</div></div>
          <span aria-hidden="true">›</span>
        </a>
      )}
    </>
  );
}

// ---------- levels ----------

function WeekDots({ l }: { l: LevelState }) {
  const last = l.weeks.slice(-WEEKS_TO_STEP);
  const pad = Array.from({ length: WEEKS_TO_STEP - last.length });
  return (
    <span class="ex-dots" aria-hidden="true">
      {pad.map((_, i) => <span key={`p${i}`} class="ex-dot" />)}
      {last.map((w) => <span key={w.week} class={`ex-dot ${w.result === 'good' ? 'full' : w.hit > 0 ? 'half' : ''}`} />)}
    </span>
  );
}

function Levels({ model }: { model: Model }) {
  const { saveLevels, toast } = useApp();
  const today = todayIso();
  const monday = weekStart(today);
  const all = model.exercise.configs.map((c) => ({ c, l: model.exercise.levels.get(c.key)! })).filter((x) => x.l);
  const recent = all.filter((x) => (x.l.why === 'Step up' || x.l.why === 'Heavier') && x.l.since >= monday);
  const hold = async (c: LevelConfig, l: LevelState) => {
    const prev = [...l.history].reverse().find((h) => h.date < l.since);
    if (!prev) return;
    try {
      await saveLevels([{ date: today, exercise: c.key, level: prev.level, unit: c.unit, kg: prev.kg, why: 'Set by hand' }]);
      toast(`${c.name} held at ${levelText(prev.level, c, prev.kg)}`);
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <>
      {recent.map(({ c, l }) => {
        const prev = [...l.history].reverse().find((h) => h.date < l.since);
        return (
          <div key={c.key} class="card ex-stepped">
            <div class="small" style={{ fontWeight: 700, letterSpacing: '.04em' }}>STEPPED UP {shortDate(l.since).toUpperCase()}</div>
            <b style={{ fontSize: '16px' }}>{c.name}: {prev ? levelText(prev.level, c, prev.kg) : ''} → {levelText(l.level, c, l.kg)}</b>
            <div class="small">{l.why === 'Heavier' ? 'You reached the most reps at the lighter weight, so it moved up a weight and the reps start lower.' : `You hit your level on ${c.goodDays}+ days for ${WEEKS_TO_STEP} weeks running.`} Too much?</div>
            {prev && <div class="row" style={{ marginTop: '6px' }}><button class="btn small-btn" type="button" onClick={() => hold(c, l)}>Hold at {levelText(prev.level, c, prev.kg)}</button></div>}
          </div>
        );
      })}
      <div class="card">
        <div class="card-title"><h2>Your levels</h2><a class="small" href="#/exercise/rules">How it works</a></div>
        <div class="small muted">Each one started from what you actually did lately. Hit it on enough days a week for {WEEKS_TO_STEP} weeks in a row and it steps up.</div>
        {all.map(({ c, l }) => {
          const up = stepUp(c, l.level, l.kg);
          return (
            <a key={c.key} class="ex-level" href={`#/exercise/level/${c.key}`}>
              <span style={{ fontWeight: 600 }}>{c.name}</span>
              <span style={{ fontWeight: 700, textAlign: 'right' }}>{levelText(l.level, c, l.kg)}</span>
              <span class="small muted row"><WeekDots l={l} />{l.good ? `${l.good} of ${WEEKS_TO_STEP} good weeks` : l.weeks.length ? 'counting from this week' : 'new level'}</span>
              <span class="small muted" style={{ textAlign: 'right' }}>{up ? `next ${levelText(up.level, c, up.kg)}` : 'at your max'}</span>
            </a>
          );
        })}
        <div class="small muted" style={{ marginTop: '8px' }}>Dots are the last {WEEKS_TO_STEP} weeks: filled = a good week, half = some days at the level, empty = none.</div>
      </div>
    </>
  );
}

function LevelChart({ model, c, l }: { model: Model; c: LevelConfig; l: LevelState }) {
  const today = todayIso();
  const from = addDays(weekStart(today), -7 * 11);
  const amounts = [...(model.exercise.amounts.get(c.key) ?? new Map())].filter(([d]) => d >= from && d <= today);
  const levels = l.history;
  const lvAt = (d: IsoDate) => { let v: number | null = null; for (const h of levels) { if (h.date <= d) v = h.level; } return v; };
  const days: IsoDate[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) days.push(d);
  const maxV = Math.max(c.max * 0.5, ...amounts.map(([, a]) => a.v), ...days.map((d) => lvAt(d) ?? 0)) * 1.1 || 1;
  const W = 340, H = 150, x0 = 28;
  const x = (i: number) => x0 + (i / Math.max(1, days.length - 1)) * (W - x0 - 4);
  const y = (v: number) => H - 18 - (v / maxV) * (H - 28);
  let path = '';
  days.forEach((d, i) => { const v = lvAt(d); if (v == null) return; path += `${path ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `; });
  const idx = new Map(days.map((d, i) => [d, i]));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${c.name}: level over the last 12 weeks with each logged day`} style={{ width: '100%', height: 'auto' }}>
      <line x1={x0} x2={W} y1={H - 18} y2={H - 18} stroke="var(--line)" />
      <text x={0} y={y(l.level) + 4} font-size={10} fill="var(--muted)">{c.unit === 'steps' ? `${Math.round(l.level / 1000)}k` : l.level}</text>
      <path d={path} fill="none" stroke="var(--accent)" stroke-width={2.5} />
      {amounts.map(([d, a]) => {
        const lv = lvAt(d);
        return <circle key={d} cx={x(idx.get(d)!)} cy={y(a.v)} r={3.2} fill={lv == null ? 'var(--accent-faint)' : a.v >= lv ? 'var(--good)' : 'var(--goal)'}><title>{`${formatWithDay(d)}: ${a.v}`}</title></circle>;
      })}
      <text x={x0} y={H - 4} font-size={10} fill="var(--muted)">{shortDate(from)}</text>
      <text x={W - 4} y={H - 4} font-size={10} fill="var(--muted)" text-anchor="end">today</text>
    </svg>
  );
}

function LevelDetail({ model, k }: { model: Model; k: string }) {
  const { saveLevels, saveSettings, toast } = useApp();
  const c = model.exercise.configs.find((x) => x.key === k);
  const l = model.exercise.levels.get(k);
  const raw = model.settings.raw;
  const [setTo, setSetTo] = useState('');
  const [rules, setRules] = useState(() => ({
    step: raw[levelKey(k, 'step')] ?? '', max: raw[levelKey(k, 'max')] ?? '', weights: raw[levelKey(k, 'weights')] ?? '', reset: raw[levelKey(k, 'reset')] ?? '',
  }));
  const [busy, setBusy] = useState(false);
  if (!c || !l) return <div class="page"><a href="#/exercise/levels">‹ Levels</a><div class="card muted">No level for that exercise.</div></div>;
  const info = moveInfo(k);
  const today = todayIso();
  const write = async (level: number, kg: number | null) => {
    setBusy(true);
    try {
      await saveLevels([{ date: today, exercise: k, level: r2(level), unit: c.unit, kg, why: 'Set by hand' }]);
      toast(`${c.name} set to ${levelText(level, c, kg)}`);
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const saveRules = async () => {
    setBusy(true);
    try {
      const out: Record<string, string> = { [levelKey(k, 'step')]: rules.step.trim(), [levelKey(k, 'max')]: rules.max.trim() };
      out[levelKey(k, 'weights')] = parseWeights(rules.weights).join(', ');
      if (info?.weighted || parseWeights(rules.weights).length) out[levelKey(k, 'reset')] = rules.reset.trim();
      await saveSettings(out);
      toast('Rules saved');
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const resultText = (w: LevelState['weeks'][number]) => w.result === 'away' ? 'Nothing logged' : w.result === 'good' ? (w.change ? `Good week · ${w.change.toLowerCase()}` : 'Good week') : (w.change ? `Short · ${w.change.toLowerCase()}` : 'Short week');
  const kgSeen = [...new Set([...(model.exercise.amounts.get(k)?.values() ?? [])].map((a) => a.kg).filter((x): x is number => !!x))].sort((a, b) => a - b);
  return (
    <div class="page">
      <a href="#/exercise/levels">‹ Levels</a>
      <h1>{c.name}</h1>
      <div class="card">
        <div class="between"><h2 style={{ margin: 0 }}>Level now</h2><b style={{ fontSize: '22px' }}>{levelText(l.level, c, l.kg)}</b></div>
        <div class="small muted">Since {formatWithDay(l.since)} ({l.why.toLowerCase()}). This week: {l.thisWeek.hit} of {l.thisWeek.need} days at the level. {l.atMax ? 'At your max.' : `Next: ${l.next}.`}</div>
        <LevelChart model={model} c={c} l={l} />
        <div class="small muted">Blue line: your level. Dots: days logged, green at or over the level, orange under, pale before levels started.</div>
      </div>
      {l.weeks.length > 0 && (
        <Card title="Week by week">
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Week of</th><th class="num">Days at level</th><th>Result</th></tr></thead>
            <tbody>{[...l.weeks].reverse().slice(0, 12).map((w) => <tr key={w.week}><td>{shortDate(w.week)}</td><td class="num">{w.hit} of {w.logged}</td><td>{resultText(w)}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}
      <Card title="Change it yourself" note="Every change, yours or automatic, is a row in the Exercise levels tab with the reason.">
        <div class="row" style={{ flexWrap: 'wrap' }}>
          <button class="btn small-btn" type="button" disabled={busy || l.level - c.step < c.min - 1e-9} onClick={() => write(l.level - c.step, l.kg)}>Step down</button>
          {!l.atMax && <button class="btn small-btn" type="button" disabled={busy} onClick={() => { const u = stepUp(c, l.level, l.kg); if (u) void write(u.level, u.kg); }}>Step up now</button>}
          <label class="field" style={{ width: '110px' }}><span class="sr-only">New level</span><input type="text" inputMode="decimal" placeholder="number" value={setTo} onInput={(e) => setSetTo((e.target as HTMLInputElement).value)} /></label>
          <button class="btn small-btn" type="button" disabled={busy || !(Number(setTo) > 0)} onClick={() => write(Number(setTo), l.kg)}>Set</button>
        </div>
      </Card>
      <Card title="Rules for this one" note={info?.weighted || c.weights.length ? 'With weights listed, reaching the max reps moves you up to the next weight and the reps go back to the reset number.' : 'At the max the level stops going up. Add weights (kg) if you hold a dumbbell or plate for this one.'}>
        <div class="form-grid">
          <label class="field">Step<input type="text" inputMode="decimal" placeholder={String(c.step)} value={rules.step} onInput={(e) => setRules({ ...rules, step: (e.target as HTMLInputElement).value })} /></label>
          <label class="field">Max<input type="text" inputMode="decimal" placeholder={String(c.max)} value={rules.max} onInput={(e) => setRules({ ...rules, max: (e.target as HTMLInputElement).value })} /></label>
          {<label class="field">Weights (kg){!info?.weighted && <span class="small muted"> · optional</span>}<input type="text" placeholder={kgSeen.length ? kgSeen.join(', ') : 'e.g. 12, 17'} value={rules.weights} onInput={(e) => setRules({ ...rules, weights: (e.target as HTMLInputElement).value })} /></label>}
          {(info?.weighted || !!rules.weights.trim()) && <label class="field">Reps after a heavier weight<input type="text" inputMode="numeric" placeholder={String(c.resetReps)} value={rules.reset} onInput={(e) => setRules({ ...rules, reset: (e.target as HTMLInputElement).value })} /></label>}
        </div>
        {kgSeen.length > 0 && !rules.weights && <div class="small muted" style={{ marginTop: '6px' }}>Weights you've logged: {kgSeen.join(', ')} kg.</div>}
        <button class="btn primary" type="button" disabled={busy} onClick={saveRules} style={{ marginTop: '10px' }}>Save rules</button>
      </Card>
    </div>
  );
}

function RulesPage() {
  const rules: [string, string][] = [
    ['Starting level', 'What you did on a typical day you logged in the last 4 weeks, rounded down to a step. Nothing logged: the lowest level.'],
    ['Good week', 'The level reached on enough days, Monday to Sunday: 3 for strength (Settings › Exercise levels), 5 for walking and steps.'],
    ['Step up', `After ${WEEKS_TO_STEP} good weeks in a row, up one step, to the max you set.`],
    ['Heavier weight', 'For dumbbell moves with weights listed: past the max reps it moves to the next weight and the reps start again lower.'],
    ['Short week', 'The count starts again; the level stays.'],
    ['Ease back', `${WEEKS_TO_STEP} weeks in a row well under the level (fewer than half the days needed): down one step.`],
    ['Back from a break', '2+ weeks with nothing logged (a trip, being sick): restarts from what you do in your first week back, if that is lower.'],
    ['Your say', 'Hold, step down, step up or set any number on an exercise\'s page. Every change is a row in the Exercise levels tab.'],
  ];
  return (
    <div class="page">
      <a href="#/exercise/levels">‹ Levels</a>
      <h1>How levels step up</h1>
      <div class="card">
        {rules.map(([a, b]) => <div key={a} class="ex-rule"><b>{a}</b><div class="small">{b}</div></div>)}
      </div>
      <div class="small muted">Step, max and weights are set per exercise on its Levels page. The Target cell in Tracking is written with that day's level when you save a session.</div>
    </div>
  );
}

// ---------- timer ----------

type Mode = 'hold' | 'rest' | 'stopwatch';

function beep(freq = 880, ms = 160) {
  try {
    const Ctx = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + ms / 1000);
    o.onended = () => ctx.close();
  } catch { /* no audio */ }
  try { navigator.vibrate?.(ms); } catch { /* no vibration */ }
}

function TimerPage({ model, k }: { model: Model; k: string }) {
  const { saveLog, addExLog, toast } = useApp();
  const c = model.exercise.configs.find((x) => x.key === k) ?? model.exercise.configs.find((x) => x.key === 'plank');
  const l = c ? model.exercise.levels.get(c.key) : undefined;
  const target = Math.round((l?.level ?? 0.5) * 60);
  const [mode, setMode] = useState<Mode>('hold');
  const [started, setStarted] = useState<number | null>(null);
  const [acc, setAcc] = useState(0);
  const [, tick] = useState(0);
  const [saving, setSaving] = useState(false);
  const fired = useRef(new Set<string>());
  const lock = useRef<{ release(): Promise<void> } | null>(null);
  const ready = mode === 'hold' ? 5 : 0;
  const goal = mode === 'rest' ? 60 : target;
  const running = started != null;
  const t = acc + (running ? (Date.now() - started!) / 1000 : 0);
  const el = Math.max(0, t - ready);
  const inReady = (running || t > 0) && t < ready;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (!running) return;
    const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    nav.wakeLock?.request('screen').then((w) => { lock.current = w; }).catch(() => {});
    return () => { lock.current?.release().catch(() => {}); lock.current = null; };
  }, [running]);
  useEffect(() => {
    if (!running || mode === 'stopwatch') return;
    const marks: [string, boolean, number][] = [
      ['go', ready > 0 && t >= ready, 1320],
      ['half', el >= goal / 2, 660],
      ['ten', goal > 20 && el >= goal - 10, 660],
      ['done', el >= goal, 1320],
    ];
    for (const [id, now, f] of marks) if (now && !fired.current.has(id)) { fired.current.add(id); beep(f, id === 'done' ? 500 : 160); }
  });

  const reset = () => { setStarted(null); setAcc(0); fired.current.clear(); };
  const toggle = () => {
    if (running) { setAcc(t); setStarted(null); } else setStarted(Date.now());
  };
  const save = async () => {
    if (!c) return;
    setSaving(true);
    try {
      const mins = Math.round((el / 60) * 20) / 20;
      const had = model.exercise.amounts.get(c.key)?.get(todayIso())?.v ?? 0;
      if (BUILT_IN.includes(c.key)) {
        const r = await saveLog({ date: todayIso(), fields: {}, supps: {}, exercises: { [c.key]: String(r2(had + mins)) }, targets: l ? { [c.key]: l.level } : {} });
        toast(r.queued ? 'Saved on this device' : `${c.name}: ${mins} min saved`);
      } else {
        await addExLog([{ date: todayIso(), exercise: c.key, amount: mins, unit: 'min', kg: null }]);
        toast(`${c.name}: ${mins} min saved`);
      }
      reset();
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
  };

  const left = mode === 'stopwatch' ? el : goal - el;
  const over = mode !== 'stopwatch' && left < 0;
  const secs = Math.floor(Math.abs(inReady ? ready - t : left));
  const clock = `${over ? '+' : ''}${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const frac = inReady ? 0 : mode === 'stopwatch' ? (el % 60) / 60 : Math.min(1, el / Math.max(1, goal));
  const R = 112, C = 2 * Math.PI * R;
  const timed = model.exercise.configs.filter((x) => moveInfo(x.key)?.timed);
  return (
    <div class="page">
      <a href="#/exercise">‹ Session</a>
      <h1>Timer</h1>
      <div class="seg wide" role="group" aria-label="Timer mode">
        {(['hold', 'rest', 'stopwatch'] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m ? 'true' : 'false'} onClick={() => { reset(); setMode(m); }}>{m === 'hold' ? 'Hold' : m === 'rest' ? 'Rest' : 'Stopwatch'}</button>)}
      </div>
      {mode === 'hold' && timed.length > 1 && (
        <div class="chips">{timed.map((x) => <a key={x.key} class="chip" aria-pressed={x.key === c?.key ? 'true' : 'false'} href={`#/exercise/timer/${x.key}`} style={{ display: 'inline-flex', alignItems: 'center' }}>{x.name}</a>)}</div>
      )}
      <div class="ex-timer">
        <svg viewBox="0 0 260 260" role="img" aria-label={`Timer ${clock}`}>
          <circle cx={130} cy={130} r={R} fill="none" stroke="var(--grid)" stroke-width={16} />
          <circle cx={130} cy={130} r={R} fill="none" stroke={over ? 'var(--good)' : inReady ? 'var(--fast-light)' : 'var(--accent)'} stroke-width={16} stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - frac)} transform="rotate(-90 130 130)" />
        </svg>
        <div class="ex-timer-mid">
          <div class="small muted" style={{ fontWeight: 700, letterSpacing: '.06em' }}>{inReady && running ? 'GET READY' : over ? 'DONE · KEEP GOING?' : mode === 'hold' ? (c?.name ?? 'HOLD').toUpperCase() : mode.toUpperCase()}</div>
          <div class="ex-clock">{clock}</div>
          <div class="small muted">{mode === 'hold' ? `level ${Math.floor(goal / 60)}:${String(goal % 60).padStart(2, '0')}` : mode === 'rest' ? 'between sets' : ''}</div>
        </div>
      </div>
      <div class="row" style={{ justifyContent: 'center' }}>
        <button class="btn" type="button" onClick={reset} style={{ width: '96px' }}>Reset</button>
        <button class="btn primary" type="button" onClick={toggle} style={{ width: '150px' }}>{running ? 'Pause' : t > 0 ? 'Resume' : 'Start'}</button>
      </div>
      {mode === 'hold' && el > 0 && !running && <button class="btn primary block" type="button" disabled={saving} onClick={save}>{saving ? 'Saving…' : `Save ${Math.round((el / 60) * 20) / 20} min to ${c?.name ?? 'today'}`}</button>}
      <div class="small muted">Hold starts with 5 seconds to get ready, then counts down your level with a beep and buzz at halfway, 10 seconds left and done. Keep going past zero and it counts up. The screen stays on while it runs.</div>
    </div>
  );
}

// ---------- guide ----------

function Guide({ model }: { model: Model }) {
  const [area, setArea] = useState<Area | 'All' | 'Dumbbells'>('All');
  const mine = new Set(model.exercise.configs.map((c) => c.key));
  const today = todayIso();
  const worked = muscleDays(model.exercise, addDays(today, -6), today);
  const walked = walkDays(model.exercise, addDays(today, -6), today) ? WALK_MUSCLES : [];
  const gaps = (Object.keys(MUSCLES) as Muscle[]).filter((m) => !worked.get(m) && !walked.includes(m));
  const list = MOVES.filter((m) => area === 'All' || (area === 'Dumbbells' ? m.weighted : m.area === area)).sort((a, b) => Number(mine.has(b.key)) - Number(mine.has(a.key)));
  return (
    <>
      <a class="card ex-tip" href="#/exercise/map">
        <div style={{ width: '64px', flex: 'none' }}><BodyMap shade={dayShade(worked, 3, walked)} label="Small muscle map" height={70} /></div>
        <div style={{ flex: 1 }}><b>Muscle map</b><div class="small muted">{gaps.length ? `${gaps.length} areas not worked in the last 7 days. See what fills them.` : 'Everything worked in the last 7 days.'}</div></div>
        <span aria-hidden="true">›</span>
      </a>
      <div class="chips">
        {(['All', 'Dumbbells', 'Chest', 'Core', 'Legs', 'Arms', 'Back'] as const).map((a) => <button key={a} class="chip" type="button" aria-pressed={area === a ? 'true' : 'false'} onClick={() => setArea(a)}>{a}</button>)}
      </div>
      <div class="card" style={{ paddingTop: '6px', paddingBottom: '6px' }}>
        {list.map((m) => (
          <a key={m.key} class="ex-move" href={`#/exercise/move/${m.key}`}>
            <MoveThumb k={m.key} />
            <div style={{ flex: 1, minWidth: 0 }}><b>{m.name}</b><div class="small muted">{m.works}</div></div>
            <span class={`ex-tag ${mine.has(m.key) ? 'mine' : ''}`}>{mine.has(m.key) ? 'in routine' : 'suggested'}</span>
            <span aria-hidden="true">›</span>
          </a>
        ))}
      </div>
      <div class="small muted">General guidance, not medical advice. Sharp or joint pain means stop.</div>
    </>
  );
}

function useAddMove() {
  const { model, saveSettings, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const change = async (key: string, add: boolean) => {
    if (!model) return;
    setBusy(true);
    try {
      const cur = extraMoves(model.settings.raw);
      const next = add ? [...new Set([...cur, key])] : cur.filter((k) => k !== key);
      await saveSettings({ exercise_extra: next.join(', ') });
      toast(add ? `${moveInfo(key)?.name} added. Its level starts low.` : `${moveInfo(key)?.name} taken out of your routine`);
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return { busy, change };
}

function MovePage({ model, k }: { model: Model; k: string }) {
  const m = moveInfo(k);
  const { busy, change } = useAddMove();
  if (!m) return <div class="page"><a href="#/exercise/guide">‹ Guide</a><div class="card muted">Not in the guide.</div></div>;
  const inRoutine = model.exercise.configs.some((c) => c.key === k);
  const c = model.exercise.configs.find((x) => x.key === k);
  const l = model.exercise.levels.get(k);
  return (
    <div class="page">
      <a href="#/exercise/guide">‹ Guide</a>
      <h1>{m.name}</h1>
      <Card title="How to do it">
        <MovePictures k={k} name={m.name} />
      </Card>
      <div class="card">
        <BodyMap shade={highlightShade(m.muscles)} label={`Muscles ${m.name} works: ${m.muscles.map((x) => MUSCLES[x]).join(', ')}`} height={220} />
        <div class="small" style={{ textAlign: 'center', marginTop: '4px' }}><b>Works:</b> {m.works}</div>
      </div>
      <Card title="Good form">
        <ul class="ex-list good">{m.cues.map((x) => <li key={x}>{x}</li>)}</ul>
        <h2 style={{ marginTop: '10px' }}>Watch for</h2>
        <ul class="ex-list warn">{m.watch.map((x) => <li key={x}>{x}</li>)}</ul>
      </Card>
      <Card title="Easier or harder">
        <div class="small"><b>Easier:</b> {m.easier}</div>
        <div class="small" style={{ marginTop: '4px' }}><b>Harder:</b> {m.harder}</div>
      </Card>
      {c && l && c.weights.length > 0 && <Ladder c={c} l={l} />}
      {c && l && <a class="btn" href={`#/exercise/level/${k}`}>Level: {levelText(l.level, c, l.kg)} ›</a>}
      {!BUILT_IN.includes(k) && (
        <button class={`btn ${inRoutine ? '' : 'primary'} block`} type="button" disabled={busy} onClick={() => change(k, !inRoutine)}>{inRoutine ? 'Take out of my routine' : 'Add to my routine'}</button>
      )}
      <div class="small muted">General guidance, not medical advice. Sharp or joint pain means stop, not push through.</div>
    </div>
  );
}

function Ladder({ c, l }: { c: LevelConfig; l: LevelState }) {
  const steps: { level: number; kg: number | null }[] = [];
  let cur: { level: number; kg: number | null } | null = { level: l.level, kg: l.kg };
  for (let i = 0; i < 6 && cur; i++) {
    steps.push(cur);
    const u = stepUp(c, cur.level, cur.kg);
    cur = u ? { level: u.level, kg: u.kg } : null;
  }
  return (
    <Card title="Your ladder: reps first, then kg" note={`Past ${c.max} reps it moves up to the next weight and back to ${c.resetReps} reps.`}>
      {steps.map((s, i) => (
        <div key={i} class="row" style={{ padding: '5px 0' }}>
          <span class={`ex-dot ${i === 0 ? 'full' : ''}`} />
          <span style={{ fontWeight: i === 0 ? 700 : 500 }}>{levelText(s.level, c, s.kg)}</span>
          <span class="small muted">{i === 0 ? 'now' : i > 0 && s.kg !== steps[i - 1].kg ? 'heavier, reps reset' : ''}</span>
        </div>
      ))}
    </Card>
  );
}

function MapPage({ model }: { model: Model }) {
  const today = todayIso();
  const [range, setRange] = useState<7 | 28>(7);
  const worked = useMemo(() => muscleDays(model.exercise, addDays(today, -(range - 1)), today), [model, range]);
  const gaps = gapMoves(model.exercise, worked);
  const { busy, change } = useAddMove();
  const walks = useMemo(() => walkDays(model.exercise, addDays(today, -(range - 1)), today), [model, range]);
  const walked = walks ? WALK_MUSCLES.filter((m) => !worked.get(m)) : [];
  const names = (l: Muscle[]) => l.map((m) => MUSCLES[m].toLowerCase()).join(', ');
  const none = (Object.keys(MUSCLES) as Muscle[]).filter((m) => !worked.get(m) && !walked.includes(m));
  const full = range === 7 ? 3 : 10;
  return (
    <div class="page">
      <a href="#/exercise/guide">‹ Guide</a>
      <h1>Muscle map</h1>
      <div class="card">
        <div class="between"><h2 style={{ margin: 0 }}>What you worked</h2>
          <div class="seg" role="group" aria-label="Range">{([7, 28] as const).map((r) => <button key={r} type="button" aria-pressed={range === r ? 'true' : 'false'} onClick={() => setRange(r)}>{r === 7 ? '7 days' : '4 weeks'}</button>)}</div>
        </div>
        <BodyMap shade={dayShade(worked, full, walked)} label={`Muscle map for the last ${range} days. ${walked.length ? `Walking only: ${names(walked)}. ` : ''}Not worked: ${none.map((m) => MUSCLES[m]).join(', ') || 'none'}.`} />
        <div class="row small" style={{ flexWrap: 'wrap', gap: '6px 12px' }}>
          <span class="row"><span class="ex-key" style={{ background: 'var(--grid)', border: '1.5px solid var(--goal)' }} />none</span>
          <span class="row"><span class="ex-key" style={{ background: 'var(--good)', opacity: 0.3 }} />1 day</span>
          <span class="row"><span class="ex-key" style={{ background: 'var(--good)' }} />{full}+ days</span>
          {walked.length > 0 && <span class="row"><span class="ex-key" style={{ background: 'var(--accent)', opacity: 0.4 }} />walking only</span>}
        </div>
        {walked.length > 0 && <div class="small muted" style={{ marginTop: '6px' }}>Walking only: {names(walked)}. You reached your walking target on {walks} {walks === 1 ? 'day' : 'days'}. A strength move works them harder.</div>}
        {none.length > 0 && <div class="small muted" style={{ marginTop: '6px' }}>Not worked: {names(none)}.</div>}
      </div>
      <Card title="Fill the gaps" note="Moves for dumbbells and the floor. Adding one gives it a level that starts low; it logs in the Exercise log tab.">
        {!gaps.length && <div class="small muted">Nothing missing in this range.</div>}
        {gaps.slice(0, 6).map((g) => {
          const m = moveInfo(g.key)!;
          return (
            <div key={g.key} class="ex-move">
              <a href={`#/exercise/move/${g.key}`} style={{ flex: 1, minWidth: 0, color: 'inherit' }}><b>{m.name}</b><div class="small muted">Fills: {g.covers.map((x) => MUSCLES[x].toLowerCase()).join(', ')}</div></a>
              <button class="btn small-btn primary" type="button" disabled={busy} onClick={() => change(g.key, true)}>Add</button>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
