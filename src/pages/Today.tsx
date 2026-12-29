import { useApp } from '../state';
import { addDays, formatWithDay, isIsoDate, todayIso, type IsoDate } from '../data/dates';
import { fastSummary, foodSummary } from '../calc/summary';
import { bpPage, overLabel } from '../calc/bp';
import { rolling7, weightHeadline, weighIns } from '../calc/weight';
import { checkinAverage } from '../calc/today';
import { LogForm } from './Log';
import { LineChart } from '../ui/LineChart';
import { StatusBar } from '../ui/StatusBar';
import { Tile } from '../ui/Tile';
import { fmt, monthYear, signed, tone } from '../ui/format';
import { eventBands } from '../ui/bands';
import { ReviewsLine } from './WeekCard';
import { FastTodayCard } from './Fast';
import { IconSettings } from '../ui/icons';
import { GoalsCard } from './Goals';
import { PlanTodayCard } from './Plan';
import { TargetsTodayCard } from './targets/Today';
import { BodySignalsCard, HeadsUpCard, LearnCard } from './TodayParts';
import { MissedYesterday, TodoCard } from './TodoCard';
import { DaySwitch, dayName } from '../ui/DaySwitch';

// Today, in one order every day: heads-up (only when needed), the plan, one
// To do list, the fast; then how you're doing, tests and findings, your week.
// On wide screens heads-up, to-dos and the fast sit in the side menu instead
// (see RightNow), and the Log form sits on the right.

/** An earlier day from Today: the same list with its gaps, to fill in or put right. */
function PastDay({ date }: { date: IsoDate }) {
  const { model } = useApp();
  return (
    <div class="page">
      <div>
        <div class="muted small" style={{ fontWeight: 500 }}>{formatWithDay(date)} · <a href={`#/day/${date}`}>See the whole day ›</a></div>
        <h1>{dayName(date)}</h1>
      </div>
      <DaySwitch date={date} />
      <StatusBar />
      {model && (
        <div class="today">
          <div class="stack" style={{ gap: '14px' }}>
            <TodoCard key={date} model={model} date={date} />
            <a class="card between phone-log" href={`#/track/${date}`} style={{ color: 'inherit' }}>
              <span><b>Meal note, fasting and life events</b><br /><span class="small muted">In Track, for this day</span></span>
              <span aria-hidden="true">›</span>
            </a>
          </div>
          <aside class="side" aria-label={`Log ${formatWithDay(date)}`}>
            <h2 style={{ margin: '0 0 10px' }}>Log, {formatWithDay(date)}</h2>
            <LogForm key={date} date={date} compact />
          </aside>
        </div>
      )}
    </div>
  );
}

export function TodayPage({ date }: { date?: string }) {
  return date && isIsoDate(date) && date < todayIso() ? <PastDay date={date} /> : <TodayNow />;
}

function TodayNow() {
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
  const bp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).last7;
  const bpOver = overLabel(bp);
  const mood = checkinAverage(model, 'mood', today);
  const energy = checkinAverage(model, 'energy', today);

  const weight = head.avg7 != null && (
    <a href="#/trends/weight" class="stack" style={{ color: 'inherit', gap: '4px' }}>
      <div class="small muted" style={{ fontWeight: 500 }}>Weight, 7-day average</div>
      <div class="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span class="big">{fmt(head.avg7, 1, 'kg')}</span>
        <span class={`${tone(head.avg7Change)}`} style={{ fontWeight: 600 }}>{signed(head.avg7Change, 1)} vs week before</span>
      </div>
      <LineChart label="Weight, last 30 days" points={last30.map((p) => ({ date: p.date, dot: p.kg, line: p.avg, breakBefore: p.breakBefore }))} goal={s.goalKg} height={110} unit="kg" bands={eventBands(model.lifeEvents)} />
      <div class="small muted">
        {head.toGo == null ? 'Set a goal weight in Settings' : head.goalDate === 'reached' ? 'Goal reached' : `${fmt(head.toGo, 1)} kg to goal · on pace for ${monthYear(head.goalDate as string)}`}
      </div>
    </a>
  );

  return (
    <div class="page">
      <div class="between" style={{ alignItems: 'flex-start' }}>
        <div>
          <div class="muted small" style={{ fontWeight: 500 }}>{formatWithDay(today)} · <a href={`#/day/${today}`}>See the whole day ›</a></div>
          <h1>Today</h1>
        </div>
        <a class="btn quiet phone-only" href="#/setup" aria-label="Settings"><IconSettings /></a>
      </div>
      <DaySwitch date={today} />
      <StatusBar />
      <div class="today">
        <div class="stack" style={{ gap: '14px' }}>
          <div class="phone-now"><HeadsUpCard model={model} /></div>
          <PlanTodayCard model={model} />
          <div class="phone-now stack" style={{ gap: '14px' }}><MissedYesterday model={model} /><TodoCard model={model} /></div>
          <div class="phone-now"><FastTodayCard model={model} note={fast.count ? `7-day average ${fmt(fast.avg, 1, 'h')} · ${fast.hitGoal} of ${fast.count} hit ${s.fastGoalHours} h` : undefined} /></div>

          <div class="section-label" style={{ marginTop: '6px' }}>How you're doing</div>
          <TargetsTodayCard model={model} today={today} />
          <BodySignalsCard model={model} />
          <GoalsCard model={model} top={weight || undefined} />
          <div class="tiles three">
            <Tile label="Carbs" value={fmt(food.avgCarbs, 0, 'g')} sub={`7-day avg · ketosis ${fmt(food.avgKetosis, 1)}${food.avgKetosisPpm != null ? ` (${fmt(food.avgKetosisPpm, 0)} ppm)` : ''}`} />
            <Tile
              label="BP"
              value={bp.sys != null ? `${fmt(bp.sys, 0)}/${fmt(bp.dia, 0)}` : '–'}
              sub={!bp.sets ? 'No readings in 7 days' : bpOver ? '7-day avg · at or above limit' : `7-day avg · below ${limits.sys}/${limits.dia}`}
              subClass={!bp.sets ? '' : bpOver ? 'bad' : 'good'}
            />
            <Tile label="Feeling" value={mood ? fmt(mood.avg, 1) : '–'} sub={mood ? `7-day mood · energy ${energy ? fmt(energy.avg, 1) : '–'}` : 'From your check-ins'} />
          </div>

          <LearnCard model={model} />

          <ReviewsLine model={model} />
        </div>
        <aside class="side" aria-label="Log today">
          <h2 style={{ margin: '0 0 10px' }}>Log</h2>
          <LogForm date={today} compact />
        </aside>
      </div>
    </div>
  );
}
