import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso, weekStart, type IsoDate } from '../data/dates';
import { BMI_ZONES, bmiHeadline, bmiWeekly, rolling7, weightHeadline, weighIns } from '../calc/weight';
import { mean } from '../calc/stats';
import type { DayRow } from '../data/tracking';
import { LineChart } from '../ui/LineChart';
import { StatusBar } from '../ui/StatusBar';
import { Tile } from '../ui/Tile';
import { fmt, monthYear, shortDate, signed, tone } from '../ui/format';
import { SleepTopic } from './trends/Sleep';
import { ActivityTopic } from './trends/Activity';
import { HeartTopic } from './trends/Heart';
import { BpTopic } from './trends/Bp';
import { JourneysTopic } from './trends/Journeys';
import { FoodTopic } from './trends/Food';
import { HistamineTopic } from './trends/Histamine';
import { PortionsTopic } from './trends/Portions';
import { FastingTopic } from './trends/Fasting';
import { DrinksTopic } from './trends/Drinks';
import { SupplementsTopic } from './trends/Supplements';
import { GlucoseTopic } from './trends/Glucose';
import { LabsTopic } from './trends/Labs';
import { FeelTopic } from './trends/Feel';
import { MoodTopic } from './trends/Mood';
import { TimeSpentTopic } from './trends/TimeSpent';
import { AllergyTopic } from './trends/Allergy';
import { PatternsTopic } from './trends/Patterns';
import type { FunctionComponent } from 'preact';
import { eventBands } from '../ui/bands';
import { TopicWarnings } from './Warnings';
import { WeightTrendCard } from './trends/WeightTrend';
import { modelPins } from '../calc/pins';
import { TOPIC_OUTCOME, WhatChangesLink } from './WhatChanges';

const PAGES: Record<string, FunctionComponent> = {
  weight: () => <WeightTopic />,
  journeys: JourneysTopic,
  sleep: SleepTopic,
  activity: ActivityTopic,
  heart: HeartTopic,
  bp: BpTopic,
  food: FoodTopic,
  histamine: HistamineTopic,
  portions: PortionsTopic,
  fasting: FastingTopic,
  drinks: DrinksTopic,
  supplements: SupplementsTopic,
  glucose: GlucoseTopic,
  labs: LabsTopic,
  feel: FeelTopic,
  mood: MoodTopic,
  time: TimeSpentTopic,
  allergy: AllergyTopic,
  patterns: PatternsTopic,
};

type Group = 'Body' | 'Food';

export const TOPICS: { id: string; label: string; group: Group }[] = [
  { id: 'weight', label: 'Weight and BMI', group: 'Body' },
  { id: 'sleep', label: 'Sleep', group: 'Body' },
  { id: 'activity', label: 'Activity', group: 'Body' },
  { id: 'heart', label: 'Heart rate', group: 'Body' },
  { id: 'bp', label: 'Blood pressure', group: 'Body' },
  { id: 'labs', label: 'Blood tests', group: 'Body' },
  { id: 'feel', label: 'How you feel', group: 'Body' },
  { id: 'mood', label: 'Mood (LifeHelper)', group: 'Body' },
  { id: 'time', label: 'Time spent (LifeData)', group: 'Body' },
  { id: 'allergy', label: 'Allergy', group: 'Body' },
  { id: 'patterns', label: 'Weekdays and seasons', group: 'Body' },
  { id: 'journeys', label: 'Past journeys', group: 'Body' },
  { id: 'food', label: 'Food', group: 'Food' },
  { id: 'histamine', label: 'Histamine and FODMAP', group: 'Food' },
  { id: 'portions', label: 'Portions', group: 'Food' },
  { id: 'fasting', label: 'Fasting', group: 'Food' },
  { id: 'drinks', label: 'Drinks', group: 'Food' },
  { id: 'supplements', label: 'Supplements', group: 'Food' },
  { id: 'glucose', label: 'Glucose (CGM)', group: 'Food' },
];

const RANGES = [
  { id: '1M', days: 30 },
  { id: '3M', days: 91 },
  { id: '1Y', days: 365 },
  { id: 'All', days: 0 },
];

const GROUPS: Group[] = ['Body', 'Food'];

export function TrendsPage({ topic }: { topic: string }) {
  const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];
  const shown = TOPICS.filter((t) => t.group === current.group);
  const first = (g: Group) => TOPICS.find((t) => t.group === g)!.id;
  const P = PAGES[current.id];
  return (
    <div class="page">
      <div class="row" style={{ gap: '10px', alignItems: 'center' }}>
        <a class="btn" href="#/insights" aria-label="Back to Insights">‹</a>
        <h1 style={{ margin: 0 }}>{current.label}</h1>
      </div>
      <StatusBar />
      <div class="group-switch" role="navigation" aria-label="Body, food or tests">
        {GROUPS.map((g) => <a key={g} href={`#/trends/${first(g)}`} aria-current={g === current.group ? 'page' : undefined}>{g}</a>)}
        <a href="#/tests">Tests</a>
      </div>
      <div class="topics-chips" role="navigation" aria-label="Topics">
        {shown.map((t) => <a key={t.id} href={`#/trends/${t.id}`} aria-current={t.id === current.id ? 'page' : undefined}>{t.label}</a>)}
      </div>
      <div class="trends">
        <div class="stack" style={{ gap: '14px', minWidth: 0 }}>
          <TopicWarnings topic={current.id} />
          <P />
          {TOPIC_OUTCOME[current.id] && <WhatChangesLink outcome={TOPIC_OUTCOME[current.id]} />}
        </div>
      </div>
    </div>
  );
}

interface WeekRow {
  week: IsoDate;
  avgKg: number | null;
  change: number | null;
  weighIns: number;
  daysLogged: number;
  kcal: number | null;
  carbs: number | null;
  protein: number | null;
  fat: number | null;
  ketosis: number | null;
  ketosisPpm: number | null;
}

function weekly(days: DayRow[]): WeekRow[] {
  const by = new Map<IsoDate, DayRow[]>();
  for (const d of days) by.set(weekStart(d.date), [...(by.get(weekStart(d.date)) ?? []), d]);
  const rows: WeekRow[] = [];
  const pick = (ds: DayRow[], k: string) => ds.map((d) => d.f[k]).filter((v): v is number => typeof v === 'number');
  for (const [week, ds] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const kg = pick(ds, 'weight').filter((v) => v >= 40 && v <= 200);
    const logged = ds.filter((d) => typeof d.f.calories === 'number' && (d.f.calories as number) >= 500);
    const r: WeekRow = {
      week,
      avgKg: mean(kg),
      change: null,
      weighIns: kg.length,
      daysLogged: logged.length,
      kcal: mean(pick(logged, 'calories')),
      carbs: mean(pick(logged, 'carbs')),
      protein: mean(pick(logged, 'protein')),
      fat: mean(pick(logged, 'fat')),
      ketosis: mean(pick(ds, 'ketosis')),
      ketosisPpm: mean(pick(ds, 'ketosisPpm')),
    };
    if (!r.weighIns && !r.daysLogged && r.ketosis == null) continue;
    const prev = rows[rows.length - 1];
    if (prev?.avgKg != null && r.avgKg != null && prev.week === addDays(week, -7)) r.change = r.avgKg - prev.avgKg;
    rows.push(r);
  }
  return rows.reverse();
}

function WeightTopic() {
  const { model } = useApp();
  const [range, setRange] = useState('3M');
  if (!model) return <div class="card muted">Your data hasn't loaded yet.</div>;
  const s = model.settings;
  const today = todayIso();
  const all = weighIns(model.days);
  const journey = s.journeyStart ? all.filter((x) => x.date >= s.journeyStart!) : all;
  const head = weightHeadline(journey, { goalKg: s.goalKg, paceKgPerWeek: s.goalPaceKgPerWeek, journeyStart: s.journeyStart });
  const sinceRestart = s.ketoRestart ? all.filter((x) => x.date >= s.ketoRestart!) : [];
  const days = RANGES.find((r) => r.id === range)!.days;
  const from = days ? addDays(today, -days) : '';
  const points = rolling7(all).filter((p) => p.date >= from);
  const bmiWeeks = s.heightM ? bmiWeekly(all, s.heightM) : [];
  const bmiHead = s.heightM ? bmiHeadline(bmiWeeks, s.heightM, head.latest?.kg) : null;
  const weeks = weekly(model.days).slice(0, 26);

  return (
    <>
      <div class="tiles wide">
        <Tile label="7-day average" value={fmt(head.avg7, 1, 'kg')} sub={`${signed(head.avg7Change, 1)} vs week before`} subClass={tone(head.avg7Change)} />
        <Tile label="Lost since journey start" value={fmt(head.lostSinceStart, 1, 'kg')} sub={head.first ? `From ${fmt(head.first.kg, 1)} kg on ${shortDate(head.first.date)}` : 'Set journey start in Settings'} />
        <Tile label="Lost since restart" value={sinceRestart.length && head.latest ? fmt(sinceRestart[0].kg - head.latest.kg, 1, 'kg') : '–'} sub={s.ketoRestart ? `Since ${shortDate(s.ketoRestart)}` : 'Set restart date in Settings'} />
        <Tile label="Goal date" value={head.goalDate === 'reached' ? 'Reached' : monthYear(head.goalDate as string | null)} sub={head.toGo != null ? `${fmt(head.toGo, 1)} kg to go at ${s.goalPaceKgPerWeek} kg/week` : 'Set goal weight in Settings'} />
      </div>

      <div class="card">
        <div class="card-title">
          <h2>Weight</h2>
          <div class="seg" role="group" aria-label="Range">
            {RANGES.map((r) => <button key={r.id} aria-pressed={range === r.id ? 'true' : 'false'} onClick={() => setRange(r.id)}>{r.id}</button>)}
          </div>
        </div>
        <LineChart label="Weight with 7-day average" points={points.map((p) => ({ date: p.date, dot: p.kg, line: p.avg, breakBefore: p.breakBefore }))} goal={s.goalKg} unit="kg" bands={eventBands(model.lifeEvents)} pins={modelPins(model)} />
        <div class="legend"><span><i class="dot" />Weigh-ins</span><span><i />7-day average</span>{s.goalKg != null && <span><i class="goal" />Goal</span>}</div>
      </div>

      <WeightTrendCard model={model} />

      {bmiHead ? (
        <div class="two-col">
          <div class="card">
            <h2>BMI by week</h2>
            <LineChart dayLink={false} label="Weekly BMI" points={bmiWeeks.filter((b) => b.week >= from).map((b, i, arr) => ({ date: b.week, line: b.bmi, breakBefore: i > 0 && addDays(arr[i - 1].week, 35) < b.week }))} goal={25} zones={BMI_ZONES} format={(n) => n.toFixed(1)} height={200} />
            <div class="small muted">Shading shows the standard adult BMI ranges: under 18.5 underweight, 18.5 to 25 healthy, 25 to 30 overweight, then obese classes I to III. The dashed line is BMI 25. BMI can't tell fat from muscle, so read it alongside body fat.</div>
          </div>
          <div class="stack">
            <Tile label="BMI, latest week" value={fmt(bmiHead.latest?.bmi, 1)} sub={`${bmiHead.band} · ${signed(bmiHead.change4w, 1)} on 4 weeks before`} />
            <Tile label="To the next band down" value={bmiHead.toNextBand ? fmt(bmiHead.toNextBand.kg, 1, 'kg') : '–'} sub={bmiHead.toNextBand?.band ?? 'Healthy or below'} />
            <Tile label="To a healthy BMI (under 25)" value={bmiHead.toHealthy != null ? fmt(bmiHead.toHealthy, 1, 'kg') : 'There'} />
          </div>
        </div>
      ) : (
        <div class="card muted">Add your height in Settings to see BMI.</div>
      )}

      <div class="card">
        <h2 style={{ marginBottom: '8px' }}>Week by week</h2>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr><th>Week of</th><th>Avg kg</th><th>Change</th><th class="opt">Weigh-ins</th><th>Days logged</th><th>kcal</th><th>Carbs</th><th class="opt">Protein</th><th class="opt">Fat</th><th>Ketosis</th><th class="opt">ppm</th></tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week}>
                  <td>{shortDate(w.week)}</td><td>{fmt(w.avgKg, 1)}</td><td class={tone(w.change)}>{signed(w.change, 1)}</td><td class="opt">{w.weighIns}</td>
                  <td>{w.daysLogged}</td><td>{fmt(w.kcal, 0)}</td><td>{fmt(w.carbs, 0)}</td><td class="opt">{fmt(w.protein, 0)}</td><td class="opt">{fmt(w.fat, 0)}</td><td>{fmt(w.ketosis, 1)}</td><td class="opt">{fmt(w.ketosisPpm, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
