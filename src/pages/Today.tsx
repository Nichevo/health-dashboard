import { WarningsCard } from './Warnings';
import { FindingNews } from './FindingNews';
import { useApp } from '../state';
import { addDays, daysBetween, formatWithDay, todayIso } from '../data/dates';
import { fastSummary, foodSummary, strengthFor } from '../calc/summary';
import { bpPage, overLabel } from '../calc/bp';
import { walkMinutesByDay } from '../calc/oura';
import { rolling7, weightHeadline, weighIns } from '../calc/weight';
import { evaluate, VERDICT_LABEL } from '../calc/testEngine';
import { buildStatus } from '../calc/status';
import { evaluateAlert } from '../calc/testKinds';
import { LogForm } from './Log';
import { LineChart } from '../ui/LineChart';
import { StatusBar } from '../ui/StatusBar';
import { Tile } from '../ui/Tile';
import { dayDate, fmt, monthYear, signed, tone } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { eventBands } from '../ui/bands';
import { WeekCard } from './WeekCard';
import { FastTodayCard } from './Fast';
import { SuppTodayCard } from './Supplements';
import { GoalsCard } from './Goals';
import { PlanTodayCard } from './Plan';
import { CheckInCard } from './CheckIn';
import { ExperimentTodayCard } from './Experiments';

export function TodayPage() {
  const { model } = useApp();
  const today = todayIso();

  if (!model) {
    return (
      <div class="page">
        <h1>Today</h1>
        <StatusBar />
      </div>
    );
  }

  const s = model.settings;
  const w = weighIns(model.days, s.journeyStart);
  const head = weightHeadline(w, { goalKg: s.goalKg, paceKgPerWeek: s.goalPaceKgPerWeek, journeyStart: s.journeyStart });
  const last30 = rolling7(w).filter((p) => p.date >= addDays(today, -30));
  const fast = fastSummary(model.days, today, s.fastGoalHours);
  const food = foodSummary(model.days, today);
  const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
  const bpp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek });
  const bp = bpp.last7;
  const bpOver = overLabel(bp);
  const walkToday = walkMinutesByDay(model.oura.workouts).get(today) ?? 0;
  const stepsToday = model.oura.byDate.get(today)?.steps ?? null;
  const strength = strengthFor(model.days, today, model.cols.exercises.map((e) => e.def)).filter((x) => x.target != null);
  const strengthDone = strength.filter((x) => x.actual != null && x.target != null && x.actual >= x.target).length;
  const todayRow = model.byDate.get(today);

  const attention: string[] = [];
  if (model.cols.problems.length) attention.push(`${model.cols.problems.length} column${model.cols.problems.length > 1 ? 's' : ''} couldn't be matched in your sheet. See Settings.`);
  if (head.latest && daysBetween(head.latest.date, today) > 2) attention.push(`No weigh-in since ${dayDate(head.latest.date)}.`);
  if (bpOver) attention.push(`Blood pressure 7-day average: ${bpOver.toLowerCase()} at or above your home limit of ${limits.sys}/${limits.dia}.`);
  if (bpp.schedule.dueToday) attention.push(`Blood pressure due this morning (${bpp.schedule.mornings} of ${bpp.schedule.target} this week).`);
  for (const t of model.tests) {
    if (t.kind !== 'alert' || /done|off/i.test(t.status)) continue;
    const a = evaluateAlert(t, model.testByDate, today);
    if (a.state === 'rising') attention.push(`Early warning, ${t.name}: ${a.change != null ? (a.pct ? `${a.change > 0 ? '+' : ''}${a.change.toFixed(0)}%` : `${a.change > 0 ? '+' : ''}${a.change.toFixed(1)}`) : ''} on the 28 days before. See Early warnings below.`);
  }
  const running = model.tests
    .filter((t) => t.kind === 'compare' && t.start && t.start <= today && (!t.end || t.end >= addDays(today, -7)))
    .map((t) => ({ t, r: evaluate(t, model.testByDate, today) }));

  // Weigh-in and BP already have their own lines above; the rest go via Status.
  const others = buildStatus(model, today).updates.filter((u) => (u.level === 'due' || u.level === 'late') && u.key !== 'weight' && u.key !== 'bp');

  const logStatus = [todayRow?.f.weight != null ? 'Weight done' : 'Weight to do', todayRow?.f.bpAmSys != null ? 'BP done' : 'BP to do'].join(' · ');

  return (
    <div class="page">
      <div>
        <div class="muted small" style={{ fontWeight: 500 }}>{formatWithDay(today)}</div>
        <h1>Today</h1>
      </div>
      <StatusBar />
      <div class="today">
        <div class="stack" style={{ gap: '14px' }}>
          <WarningsCard />
          <FindingNews />

          <CheckInCard model={model} />

          <PlanTodayCard model={model} />

          <ExperimentTodayCard model={model} />

          {(() => { const dow = (new Date().getDay() + 6) % 7; return dow >= 6 || dow === 0; })() && <WeekCard model={model} />}
          <a class="cta" href="#/log">
            <div>
              <div style={{ fontWeight: 600, fontSize: '16px' }}>Log today</div>
              <div style={{ fontSize: '13px', opacity: 0.9 }}>{logStatus}</div>
            </div>
            <IconPlus />
          </a>

          <FastTodayCard model={model} />

          <SuppTodayCard model={model} />

          <GoalsCard model={model} />

          <a class="card" href="#/trends/weight" style={{ color: 'inherit' }}>
            <div class="small muted" style={{ fontWeight: 500 }}>Weight, 7-day average</div>
            <div class="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span class="big">{fmt(head.avg7, 1, 'kg')}</span>
              <span class={`${tone(head.avg7Change)}`} style={{ fontWeight: 600 }}>{signed(head.avg7Change, 1)} vs week before</span>
            </div>
            <LineChart label="Weight, last 30 days" points={last30.map((p) => ({ date: p.date, dot: p.kg, line: p.avg, breakBefore: p.breakBefore }))} goal={s.goalKg} height={120} unit="kg" bands={eventBands(model.lifeEvents)} />
            <div class="small muted">
              {head.toGo == null ? 'Set a goal weight in Settings' : head.goalDate === 'reached' ? 'Goal reached' : `${fmt(head.toGo, 1)} kg to goal · on pace for ${monthYear(head.goalDate as string)}`}
            </div>
          </a>

          <div class="tiles">
            <Tile label="Fast, 7-day average" value={fmt(fast.avg, 1, 'h')} sub={`${fast.hitGoal} of ${fast.count} hit ${s.fastGoalHours} h`} />
            <Tile label="Carbs, 7 days" value={fmt(food.avgCarbs, 0, 'g')} sub={`Ketosis avg ${fmt(food.avgKetosis, 1)}${food.avgKetosisPpm != null ? ` (${fmt(food.avgKetosisPpm, 0)} ppm)` : ''} · ${food.daysLogged} days logged`} />
            <Tile
              label="Blood pressure, 7 days"
              value={bp.sys != null ? `${fmt(bp.sys, 0)}/${fmt(bp.dia, 0)}` : '–'}
              sub={!bp.sets ? 'No readings' : bpOver ? `${bpOver} at or above ${limits.sys}/${limits.dia}` : `Below ${limits.sys}/${limits.dia}`}
              subClass={!bp.sets ? '' : bpOver ? 'bad' : 'good'}
            />
            <Tile
              label="Walking today, so far"
              value={`${fmt(walkToday, 0)} / ${s.walkTargetMin} min`}
              sub={`Steps ${fmt(stepsToday, 0)} / ${fmt(s.stepsTarget, 0)} · Strength ${strength.length ? `${strengthDone} of ${strength.length}` : '–'}`}
            />
          </div>

          {running.length > 0 && (
            <div class="card stack">
              <div class="section-label">Tests running</div>
              {running.map(({ t, r }) => (
                <a key={t.id} class="between" href={`#/tests/${t.id}`} style={{ color: 'inherit' }}>
                  <span>{t.name}</span>
                  <span class="status-pill">{VERDICT_LABEL[r.verdict]} · {r.test.length} vs {r.comparison.length}</span>
                </a>
              ))}
            </div>
          )}

          {attention.length > 0 && (
            <div class="alert">
              <b>Needs attention</b>
              {attention.map((a) => <p key={a}>{a}</p>)}
            </div>
          )}

          {(() => { const dow = (new Date().getDay() + 6) % 7; return dow > 0 && dow < 6; })() && <WeekCard model={model} />}

          {others.length > 0 && (
            <a class="banner between" href="#/setup/status" style={{ color: 'inherit' }}>
              <span><b>Status:</b> {others.map((u) => `${u.label} ${u.value.toLowerCase()}`).join(' · ')}</span>
              <span aria-hidden="true">›</span>
            </a>
          )}
        </div>
        <aside class="side" aria-label="Log today">
          <h2 style={{ margin: '0 0 10px' }}>Log</h2>
          <LogForm date={today} compact />
        </aside>
      </div>
    </div>
  );
}
