import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso, weekStart } from '../../data/dates';
import { activityDays, activityWeekly, eveningWalkDays, latestVo2, walkMinutesByDay, walkSleep, type ActivityDay, type Hit } from '../../calc/oura';
import { activityTargets, strengthLevels } from '../../calc/exerciseModel';
import { mean } from '../../calc/stats';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Calendar, ViewSwitch, useCalendarView } from '../../ui/Calendar';
import { Card, Meter, NoOura, RangePicker, dayX, useChartRange, xDate } from './common';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function ActivityTopic() {
  const { model } = useApp();
  const [weekBack, setWeekBack] = useState(0);
  const range = useChartRange('6M');
  const [cal, setCal] = useCalendarView('walking');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  if (!model.oura.days.length && !model.oura.workouts.length) return <NoOura />;
  const s = model.settings;
  const lv = activityTargets(model.exercise, s);
  const targets = { walkMin: lv.walkTargetMin, steps: lv.stepsTarget };
  const today = todayIso();
  const yesterday = addDays(today, -1);
  const walks = walkMinutesByDay(model.oura.workouts);
  const evening = eveningWalkDays(model.oura.workouts);
  const gridFrom = addDays(weekStart(today), -26 * 7);
  const rangeFrom = range.from(today);
  const firstOura = [...model.oura.byDate.keys()].sort()[0] ?? gridFrom;
  const from = rangeFrom ? (rangeFrom < gridFrom ? weekStart(rangeFrom) : gridFrom) : weekStart(firstOura < gridFrom ? firstOura : gridFrom);
  const days = activityDays(model.oura.byDate, walks, model.byDate, from, today, targets);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const todayRow = byDate.get(today)!;

  // Averages use complete days only: today is still going.
  const last7 = days.filter((d) => d.date > addDays(yesterday, -7) && d.date <= yesterday);
  const prev7 = days.filter((d) => d.date > addDays(yesterday, -14) && d.date <= addDays(yesterday, -7));
  const walkAvg = mean(last7.map((d) => d.walkMin));
  const walkPrev = mean(prev7.map((d) => d.walkMin));
  const stepsAvg = mean(last7.map((d) => d.steps).filter((v): v is number => v != null));
  const eveningCount = last7.filter((d) => evening.has(d.date)).length;
  const vo2 = latestVo2(model.oura.days);
  const strength = strengthLevels(model.exercise, today).filter((x) => x.target != null && x.target > 0);

  const gridStart = addDays(weekStart(today), -7 * weekBack);
  const gridDays: (ActivityDay | null)[] = Array.from({ length: 7 }, (_, i) => byDate.get(addDays(gridStart, i)) ?? null);
  const weeks = activityWeekly(days.filter((d) => d.date <= yesterday && d.date >= (rangeFrom ? weekStart(rangeFrom) : '')), targets);
  const daily = days.filter((d) => d.date <= yesterday && d.date >= rangeFrom);
  const walkPoints = range.daily
    ? daily.map((d) => ({ x: dayX(d.date), y: d.walkMin }))
    : weeks.filter((w) => w.walkMin != null).map((w) => ({ x: dayX(w.week), y: w.walkMin!, faded: w.days < 4 }));
  const stepPoints = range.daily
    ? daily.filter((d) => d.steps != null).map((d) => ({ x: dayX(d.date), y: d.steps! }))
    : weeks.filter((w) => w.steps != null).map((w) => ({ x: dayX(w.week), y: w.steps! }));
  const per = range.daily ? 'day' : 'week';
  // Walking for the calendar: every day Oura synced, a year back.
  const walkCal = new Map(activityDays(model.oura.byDate, walks, model.byDate, addDays(today, -371), yesterday, targets).filter((d) => model.oura.byDate.has(d.date) || d.walkMin > 0).map((d) => [d.date, d.walkMin]));
  const ws = walkSleep(model.oura.byDate, walks, evening, s.baselineStart ?? addDays(today, -120), addDays(today, -2));

  const cell = (d: ActivityDay | null, hit: (d: ActivityDay) => Hit, text: (d: ActivityDay) => string) => {
    if (!d || d.date > today) return <div class="c future" />;
    const h = hit(d);
    return <div class={`c ${h}${d.date === today ? ' today' : ''}`} title={text(d)}>{h === 'none' ? '' : text(d)}</div>;
  };

  return (
    <>
      <Card title="Today vs targets" note="Today is still going, so walking and steps are so far, up to the last Oura sync." right={<a class="small" href="#/exercise">Exercise ›</a>}>
        <div class="stack">
          <Meter label="Walking" source="Oura walks" value={todayRow.walkMin} target={targets.walkMin} unit="min" />
          <Meter label="Steps" source="Oura" value={todayRow.steps} target={targets.steps} unit="" />
          {strength.map((x) => <Meter key={x.key} label={x.label} source="logged" value={x.actual} target={x.target!} unit={x.unit} />)}
        </div>
      </Card>

      <div class="tiles wide">
        <Tile label="Walking, 7-day average" value={fmt(walkAvg, 0, 'min')} sub={`${last7.filter((d) => d.walkMin >= targets.walkMin).length} of 7 days hit ${targets.walkMin} · ${signed(walkAvg != null && walkPrev != null ? walkAvg - walkPrev : null, 0)} vs 7 before`} subClass="" />
        <Tile label="Steps, 7-day average" value={fmt(stepsAvg, 0)} sub={`${last7.filter((d) => d.steps != null && d.steps >= targets.steps).length} of 7 days hit ${fmt(targets.steps, 0)}`} />
        <Tile label="Evening walks" value={`${eveningCount} of 7`} sub="days with a walk from 17:00" />
        <Tile label="VO2max" value={vo2 ? fmt(vo2.value, 0) : '–'} sub={vo2 ? `${shortDate(vo2.date)} · avg of 30 before ${fmt(vo2.prior30, 1)}` : 'No estimate yet'} />
      </div>

      <Card
        title={weekBack === 0 ? 'Targets hit this week' : `Week of ${shortDate(gridStart)}`}
        right={
          <div class="seg" role="group" aria-label="Week">
            <button aria-label="Earlier week" onClick={() => setWeekBack(Math.min(weekBack + 1, 25))}>‹</button>
            <button aria-label="Later week" disabled={weekBack === 0} onClick={() => setWeekBack(Math.max(weekBack - 1, 0))}>›</button>
          </div>
        }
        note="Dark = hit, light = part, grey = missed, dashed = no data or still to come. Today has an orange outline."
      >
        <div class="heat">
          <span />{DAYS.map((d, i) => <span class="h" key={i}>{d}</span>)}
          <span>Walking</span>{gridDays.map((d, i) => <span key={i}>{cell(d, (x) => x.walk, (x) => fmt(x.walkMin, 0))}</span>)}
          <span>Steps</span>{gridDays.map((d, i) => <span key={i}>{cell(d, (x) => x.stepsHit, (x) => (x.steps == null ? '' : `${Math.round(x.steps / 1000)}k`))}</span>)}
          <span>Strength</span>{gridDays.map((d, i) => <span key={i}>{cell(d, (x) => x.strength, (x) => (x.strengthTotal ? `${x.strengthDone}/${x.strengthTotal}` : ''))}</span>)}
        </div>
      </Card>

      <div class="card-title" style={{ marginTop: '4px' }}>
        <h2>Walking and steps</h2>
        <RangePicker id={range.id} setId={range.setId} />
      </div>
      <div class="two-col">
        <Card title={cal ? 'Walking, day by day' : `Walking by ${per}`} right={<ViewSwitch calendar={cal} set={setCal} />} note={cal ? `Minutes walked each day against your ${targets.walkMin} min target.` : range.daily ? `Minutes each day; dashed line is your ${targets.walkMin} min target.` : `Minutes a day; dashed line is your ${targets.walkMin} min target. Faded weeks have under 4 days of data.`}>
          {cal ? <Calendar label="Walking calendar" values={walkCal} mode={{ kind: 'target', target: targets.walkMin }} today={today} unit="min" /> : <SeriesChart
            label={`Walking minutes a day by ${per}`}
            series={[{ name: 'Walking', tone: 's1', kind: 'bars', points: walkPoints }]}
            yLines={[{ y: targets.walkMin }]}
            xFormat={xDate}
            xDates
            yFormat={(n) => n.toFixed(0)}
            unit="min"
            zero
            height={180}
            dayLink={range.daily}
          />}
        </Card>
        <Card title={`Steps by ${per}`} note={`Steps a day; dashed line is ${fmt(targets.steps, 0)}.`}>
          <SeriesChart
            label={`Steps a day by ${per}`}
            series={[{ name: 'Steps', tone: 's4', kind: 'line', points: stepPoints, gap: range.daily ? 2 : 14, withDots: range.daily }]}
            yLines={[{ y: targets.steps }]}
            xFormat={xDate}
            xDates
            yFormat={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(0))}
            height={180}
            dayLink={range.daily}
          />
        </Card>
      </div>

      <Card title="Walking and that night's sleep" note="Plain averages, with weekday, season and trips not taken out, so a small gap is a lead, not a finding. Set it up as a test to know for sure.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Days with…</th><th class="num">Days</th><th class="num">Sleep score</th><th class="num">HRV</th><th class="num opt">Fall asleep</th><th class="num opt">Stress</th></tr></thead>
            <tbody>
              {ws.map((r) => (
                <tr key={r.label}>
                  <td>{r.label}</td><td class="num">{r.days}</td><td class="num">{fmt(r.score, 1)}</td><td class="num">{fmt(r.hrv, 0)}</td>
                  <td class="num opt">{fmt(r.latency, 0, 'min')}</td><td class="num opt">{fmt(r.stress, 0, 'min')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
