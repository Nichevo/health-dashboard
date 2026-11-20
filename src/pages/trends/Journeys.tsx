import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { daysBetween, todayIso } from '../../data/dates';
import { HISTORY_COLUMNS } from '../../data/oura';
import { atDay, byDay, byWeek, firstMonths, firstWeeks, fromHistory, fromTracking, habits, lastDays, nightSummary, withDrinks, nightWeeks, type Habits, type Journey, type NightLookup, type NightSummary } from '../../calc/journeys';
import { sleepHours } from '../../calc/oura';
import { drinksByDay } from '../../calc/food';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { fmt, monthYear, shortDate, signed, tone } from '../../ui/format';
import { Card } from './common';

const TONES: Series['tone'][] = ['s1', 's2', 's3', 's4'];

const HABIT_ROWS: { label: string; get: (h: Habits) => number | null; dp: number; unit?: string; signed?: boolean }[] = [
  { label: 'Carbs a day', get: (h) => h.carbs, dp: 0, unit: 'g' },
  { label: 'Ketosis level', get: (h) => h.ketosis, dp: 1 },
  { label: 'Median fast', get: (h) => h.medianFast, dp: 1, unit: 'h' },
  { label: 'Calories logged', get: (h) => h.calories, dp: 0 },
  { label: 'Weekly change', get: (h) => h.weeklyChange, dp: 2, unit: 'kg', signed: true },
  { label: 'Drinks a day', get: (h) => (h.drinksMl == null ? null : h.drinksMl / 1000), dp: 1, unit: 'L' },
  { label: 'Caffeine a day', get: (h) => h.caffeine, dp: 0, unit: 'mg' },
  { label: 'Alcohol days a week', get: (h) => h.alcoholDays, dp: 1 },
];

export function JourneysTopic() {
  const [what, setWhat] = useState<'weight' | 'sleep'>('weight');
  return (
    <>
      <div class="seg wide" role="group" aria-label="Compare">
        <button aria-pressed={what === 'weight' ? 'true' : 'false'} onClick={() => setWhat('weight')}>Weight</button>
        <button aria-pressed={what === 'sleep' ? 'true' : 'false'} onClick={() => setWhat('sleep')}>Sleep and heart</button>
      </div>
      {what === 'weight' ? <WeightJourneys /> : <SleepJourneys />}
    </>
  );
}

const SLEEP_ROWS: { label: string; get: (s: NightSummary) => string }[] = [
  { label: 'In bed', get: (s) => fmt(s.inBed, 1, 'h') },
  { label: 'Asleep', get: (s) => fmt(s.asleep, 1, 'h') },
  { label: 'Lowest HR (Oura)', get: (s) => fmt(s.lowestHr, 0) },
  { label: 'Waking HR (phone)', get: (s) => fmt(s.morningHr, 0) },
  { label: 'Morning BP', get: (s) => (s.bpSys != null && s.bpDia != null ? `${fmt(s.bpSys, 0)}/${fmt(s.bpDia, 0)}` : '–') },
];

function SleepJourneys() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const start = s.ketoRestart ?? s.journeyStart;
  if (!start) return <div class="card muted">Set your latest restart date in Settings to compare journeys.</div>;
  const night: NightLookup = (d) => {
    const o = model.oura.byDate.get(d);
    return o ? { inBed: o.nightOk && o.inBedMin != null && o.inBedMin >= 180 ? o.inBedMin / 60 : null, asleep: sleepHours(o), lowestHr: o.lowestHr } : undefined;
  };
  const all: Journey[] = [fromTracking(model.days, start, 'Now'), ...fromHistory(model.history, night)];
  const tones = new Map(all.map((j, i) => [j.name, TONES[i % TONES.length]]));
  const sums = all.map((j) => ({ j, s: nightSummary(firstWeeks(j)) }));
  const weeksIn = Math.min(12, Math.max(1, Math.floor(daysBetween(start, todayIso()) / 7) + 1));
  const asleepNow = nightSummary(firstWeeks(all[0], weeksIn)).asleep;
  const others = all.slice(1).map((j) => ({ j, v: nightSummary(firstWeeks(j, weeksIn)).asleep })).filter((x) => x.v != null);
  const line = (key: 'asleep' | 'lowestHr' | 'morningHr', dash = (i: number) => i >= 2): Series[] =>
    all.map((j, i) => ({ name: j.name, tone: tones.get(j.name)!, kind: 'line' as const, dashed: dash(i), withDots: true, points: nightWeeks(j, key) })).filter((x) => x.points.length >= 2);
  const asleep = line('asleep');
  const hr = [...line('lowestHr'), ...line('morningHr').map((x) => ({ ...x, dashed: true }))];
  const noAsleep = all.filter((j) => !j.current && nightWeeks(j, 'asleep').length < 2 && nightWeeks(j, 'inBed').length >= 2).map((j) => j.name);
  return (
    <>
      <Card title="Sleep and heart vs before">
        <p style={{ margin: 0 }}>
          {asleepNow != null ? <>First {weeksIn} {weeksIn === 1 ? 'week' : 'weeks'} of this restart: <b>{fmt(asleepNow, 1, 'h')}</b> asleep a night.</> : <>No Oura nights since the restart yet.</>}
          {others.map(({ j, v }) => <span key={j.name}> At the same point {j.name} was <b>{fmt(v, 1, 'h')}</b>.</span>)}
        </p>
      </Card>
      <Card title="Hours asleep, by week since each start" note={`Weeks with 3 or more nights.${noAsleep.length ? ` ${noAsleep.join(' and ')} only has time in bed (the sleep app then couldn't tell asleep from awake), so it is in the table but not here.` : ''}`}>
        {asleep.length ? (
          <>
            <SeriesChart label="Hours asleep by week since each start" series={asleep} xFormat={(x) => `week ${x + 1}`} yFormat={(v) => v.toFixed(1)} unit="h" yLines={[{ y: 7, label: '7 h' }]} height={200} />
            <Legend items={asleep.map((x) => ({ name: x.name, tone: x.tone }))} />
          </>
        ) : <p class="muted small">Not enough nights yet.</p>}
      </Card>
      <Card title="First 12 weeks of each journey" note="Now and 2019 on come from your Oura ring (lowest heart rate overnight). Earlier years come from the History tab (sleep app, heart rate taken by phone on waking). The two heart rates are measured differently, so compare each only with its own kind. BP needs 3 or more readings.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th />{sums.map(({ j }) => <th class="num" key={j.name}>{j.name}</th>)}</tr></thead>
            <tbody>
              {SLEEP_ROWS.map((r) => (
                <tr key={r.label}><td>{r.label}</td>{sums.map(({ j, s: x }, i) => <td class="num" key={j.name}>{i === 0 ? <b>{r.get(x)}</b> : r.get(x)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Heart rate across each journey" note="Weekly average. Solid = Oura's lowest overnight; dashed = taken by phone on waking. Look at the slope, not the level: falling usually means fitter and lighter.">
        {hr.length ? (
          <>
            <SeriesChart label="Weekly heart rate by week since each start" series={hr} xFormat={(x) => `week ${x + 1}`} yFormat={(v) => v.toFixed(0)} unit="bpm" height={200} />
            <Legend items={hr.map((x) => ({ name: x.name, tone: x.tone }))} />
          </>
        ) : <p class="muted small">Not enough nights yet.</p>}
      </Card>
    </>
  );
}

function WeightJourneys() {
  const { model } = useApp();
  const [view, setView] = useState<'restart' | 'journey'>('restart');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const today = todayIso();
  const start = view === 'restart' ? s.ketoRestart : s.journeyStart;
  if (!start) {
    return <div class="card muted">Set your {view === 'restart' ? 'latest restart' : 'journey start'} date in Settings to compare journeys.</div>;
  }
  const drinks = drinksByDay(model.food.drinks);
  const now = withDrinks(fromTracking(model.days, start, 'Now'), drinks);
  const past = fromHistory(model.history).map((j) => withDrinks(j, drinks));
  const all: Journey[] = [now, ...past];
  const n = Math.max(0, daysBetween(start, today));
  const series: Series[] = all.map((j, i) => ({
    name: j.current ? 'Now' : j.name,
    tone: TONES[i % TONES.length],
    kind: 'line',
    dashed: !j.current && i >= 2,
    points: view === 'restart' ? byDay(j, 84) : byWeek(j),
    gap: view === 'restart' ? 21 : 6,
  }));
  const nowChange = atDay(now, n);

  return (
    <>
      <Card
        title="Where you are vs before"
        right={
          <div class="seg" role="group" aria-label="View">
            <button aria-pressed={view === 'restart' ? 'true' : 'false'} onClick={() => setView('restart')}>From restart</button>
            <button aria-pressed={view === 'journey' ? 'true' : 'false'} onClick={() => setView('journey')}>From journey start</button>
          </div>
        }
      >
        <p style={{ margin: 0 }}>
          Day <b>{n}</b> {view === 'restart' ? 'of the restart' : 'of this journey'}: <b>{signed(nowChange, 1, 'kg')}</b> from the first days' average.
          {past.map((j) => <span key={j.name}> At the same point {j.name} was <b>{signed(atDay(j, n), 1, 'kg')}</b>.</span>)}
        </p>
      </Card>

      <Card title="Weight change since each start" note={view === 'restart' ? 'Change from each start\'s days 0–2 average, by day (first 84 days).' : 'Change from each journey\'s first-week average, by week.'}>
        <SeriesChart
          label="Weight change since each journey's start"
          series={series}
          xLines={[{ x: 0 }]}
          xFormat={(x) => (view === 'restart' ? `day ${x}` : `week ${x}`)}
          yFormat={(v) => v.toFixed(1)}
          unit="kg"
          zero
          height={220}
        />
        <Legend items={series.map((x) => ({ name: x.name, tone: x.tone }))} />
      </Card>

      {past.length ? (
        <Card title="What was different" note="Each earlier journey's first 6 months against your last 28 days. Food figures use days with 500+ kcal logged; drink figures use days with drinks logged.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th /> {past.map((j) => <th class="num" key={j.name}>{j.name}</th>)}<th class="num">Last 28 days</th></tr></thead>
              <tbody>
                {HABIT_ROWS.map((r) => {
                  const cur = habits(lastDays(now, today));
                  const show = (h: Habits) => (r.signed ? signed(r.get(h), r.dp, r.unit) : fmt(r.get(h), r.dp, r.unit));
                  return (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      {past.map((j) => <td class="num" key={j.name}>{show(habits(firstMonths(j)))}</td>)}
                      <td class={`num ${r.signed ? tone(r.get(cur)) : ''}`}><b>{show(cur)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card title="Add your earlier journeys">
          <p class="small" style={{ margin: 0 }}>
            Earlier journeys come from a tab called <b>History</b> in your sheet, one row per day, with these columns: {HISTORY_COLUMNS.join(', ')}.
            Only Journey, Date and Weight are needed; the sleep and heart columns are optional. Name each journey in the Journey column (for example 2020), and it appears here.
          </p>
        </Card>
      )}

      <Card title="Your journeys">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Journey</th><th>Start</th><th class="num">Ran</th><th class="num">Change</th></tr></thead>
            <tbody>
              {all.map((j) => {
                const w = j.days.filter((d) => d.weight != null);
                const span = w.length ? daysBetween(j.start, w[w.length - 1].date) : 0;
                return (
                  <tr key={j.name}>
                    <td>{j.current ? 'Now' : j.name}</td>
                    <td>{j.current ? shortDate(j.start) : monthYear(j.start)}</td>
                    <td class="num">{span >= 70 ? `${Math.round(span / 30.4)} mo` : `${Math.round(span / 7)} wks`}</td>
                    <td class={`num ${tone(atDay(j, span))}`}>{signed(atDay(j, span), 1, 'kg')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
