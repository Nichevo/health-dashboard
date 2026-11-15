import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { daysBetween, todayIso } from '../../data/dates';
import { HISTORY_COLUMNS } from '../../data/oura';
import { atDay, byDay, byWeek, firstMonths, fromHistory, fromTracking, habits, lastDays, type Habits, type Journey } from '../../calc/journeys';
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
];

export function JourneysTopic() {
  const { model } = useApp();
  const [view, setView] = useState<'restart' | 'journey'>('restart');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const today = todayIso();
  const start = view === 'restart' ? s.ketoRestart : s.journeyStart;
  if (!start) {
    return <div class="card muted">Set your {view === 'restart' ? 'latest restart' : 'journey start'} date in Settings to compare journeys.</div>;
  }
  const now = fromTracking(model.days, start, 'Now');
  const past = fromHistory(model.history);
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
        <Card title="What was different" note="Each earlier journey's first 6 months against your last 28 days. Food figures use days with 500+ kcal logged.">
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
            Only Journey, Date and Weight are needed. Name each journey in the Journey column (for example 2020), and it appears here.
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
