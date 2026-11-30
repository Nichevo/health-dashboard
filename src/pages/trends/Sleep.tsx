import { useApp } from '../../state';
import { slowShifts } from '../../calc/shifts';
import { modelPins } from '../../calc/pins';
import { addDays, todayIso } from '../../data/dates';
import { SLEEP_ROWS, compare, dozeSummary, fromEveningMinutes, sleepByWeekday, sleepWeekly } from '../../calc/oura';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile, WhereChip } from '../../ui/Tile';
import { DAILY_NORMAL, WEEKLY_NORMAL, latestWhere, normalBand } from '../../calc/normal';
import { fmt, shortDate } from '../../ui/format';
import { Card, CompareTable, NoOura, RangePicker, dayX, normalNote, useChartRange, xDate } from './common';
import { eventBands } from '../../ui/bands';
import { CutoffSleepCard } from './CutoffSleep';
import { TimingCard } from './Timing';
import { SleepDebtCard } from './SleepDebt';
import { Calendar, ViewSwitch, serialMap, useCalendarView } from '../../ui/Calendar';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function SleepTopic() {
  const { model } = useApp();
  const range = useChartRange('6M');
  const [cal, setCal] = useCalendarView('sleep-score');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const days = model.oura.days;
  if (!days.length) return <NoOura />;
  const s = model.settings;
  const today = todayIso();
  const end = days[days.length - 1].date < today ? days[days.length - 1].date : today;
  const baseline = { start: s.baselineStart, end: s.baselineEnd };
  const hasBase = !!(s.baselineStart && s.baselineEnd);
  const rows = SLEEP_ROWS.map((r) => ({ label: r.label, c: compare(days, r.get, end, baseline), dp: r.dp, unit: r.unit, higherIsBetter: r.higherIsBetter }));
  const doze = dozeSummary(days, end);
  const weeks = sleepWeekly(days.filter((d) => d.date >= addDays(today, -26 * 7))).filter((w) => w.nights >= 4);
  const last = days[days.length - 1];
  const from = range.from(today);
  const chartPoints = range.daily
    ? days.filter((d) => d.date >= from && d.sleepScore != null).map((d) => ({ x: dayX(d.date), y: d.sleepScore! }))
    : sleepWeekly(days.filter((d) => d.date >= from)).filter((w) => w.nights >= 4 && w.score != null).map((w) => ({ x: dayX(w.week), y: w.score! }));
  // Your normal: from all history, so the band starts at the left edge of short ranges too.
  const allNightly = days.filter((d) => d.sleepScore != null).map((d) => ({ x: dayX(d.date), y: d.sleepScore! }));
  const scoreHistory = range.daily ? allNightly : sleepWeekly(days).filter((w) => w.nights >= 4 && w.score != null).map((w) => ({ x: dayX(w.week), y: w.score! }));
  const scoreBand = normalBand(scoreHistory, range.daily ? DAILY_NORMAL : WEEKLY_NORMAL, chartPoints.map((p) => p.x));
  const lastWhere = last.sleepScore != null ? latestWhere(allNightly.filter((p) => p.x <= dayX(last.date))) : null;
  const byDay = sleepByWeekday(days, addDays(today, -26 * 7));

  return (
    <>
      <div class="tiles wide">
        <Tile label="Last night" value={fmt(last.sleepScore, 0)} chip={lastWhere && <WhereChip {...lastWhere} better="high" />} sub={`${shortDate(last.date)} · ${fmt(last.sleepMin != null ? last.sleepMin / 60 : null, 1, 'h')} asleep`} />
        <Tile label="Evening dozes" value={`${doze.withDoze} of ${doze.nights}`} sub={doze.avgMin != null ? `nights · ${fmt(doze.avgMin, 0)} min on average` : 'nights in the last 7'} />
        <Tile label="Bedtime, last night" value={last.bedtime ?? '–'} sub={`Up at ${last.wake ?? '–'}`} />
        <Tile label="Readiness" value={fmt(last.readiness, 0)} sub="This morning" />
      </div>

      <Card title="Last 7 nights" note={hasBase ? `Baseline: ${shortDate(s.baselineStart)} – ${shortDate(s.baselineEnd)}. Green is better, whichever way that is.` : 'Set a comparison baseline in Settings to add a third column.'}>
        <CompareTable title="" rows={rows} hasBaseline={hasBase} />
      </Card>

      <SleepDebtCard days={days} today={today} />

      <div class="two-col">
        <Card
          title={cal ? 'Sleep score, day by day' : range.daily ? 'Nightly sleep score' : 'Weekly sleep score'}
          right={<div class="card-controls"><ViewSwitch calendar={cal} set={setCal} />{!cal && <RangePicker id={range.id} setId={range.setId} />}</div>}
          note={cal ? 'Each night against the 60 nights before it. Tap a square to read it.' : `${range.daily ? 'Each night.' : 'Weekly average, weeks with 4+ nights.'} Dashed line at 80. ${normalNote(range.daily ? 'night' : 'week')}`}
        >
          {cal ? <Calendar label="Sleep score calendar" values={serialMap(allNightly)} mode={{ kind: 'normal', better: 'high' }} today={today} /> : <SeriesChart
            label={range.daily ? 'Nightly sleep score' : 'Weekly average sleep score'}
            series={[{ name: 'Score', tone: 's1', kind: 'line', points: chartPoints, gap: range.daily ? 2 : 14, withDots: range.daily }]}
            yLines={[{ y: 80 }]}
            xLines={slowShifts(days, today).filter((x) => x.id === 'sleepScore' && x.from >= from).map((x) => ({ x: dayX(x.from), label: `${x.up ? 'up' : 'down'} from here` }))}
            normal={{ of: 'Score', band: scoreBand, better: 'high' }}
            dayLink={range.daily}
            pins={range.daily ? modelPins(model) : undefined}
            bands={eventBands(model.lifeEvents)}
            xFormat={xDate}
            xDates
            yFormat={(n) => n.toFixed(0)}
          />}
        </Card>
        <Card title="Sleep by night of the week" note="Last 26 weeks, by the night sleep started. The two shortest are dark.">
          <SeriesChart
            label="Average hours of sleep by night of the week"
            series={[
              { name: 'Hours', tone: 's3', kind: 'bars', points: byDay.filter((d) => d.hours != null && !d.short).map((d) => ({ x: d.day, y: d.hours! })) },
              { name: 'Shortest', tone: 's1', kind: 'bars', points: byDay.filter((d) => d.hours != null && d.short).map((d) => ({ x: d.day, y: d.hours! })) },
            ]}
            xFormat={(x) => DAYS[x] ?? ''}
            yFormat={(n) => n.toFixed(1)}
            unit="h"
            height={170}
          />
        </Card>
      </div>

      <TimingCard />

      <CutoffSleepCard />

      <Card title="Week by week" note="Bed and wake are the week's middle (median) times.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Week of</th><th class="num">Score</th><th class="num">Hours</th><th class="num opt">Awake</th><th class="num">HRV</th><th class="num">Bed</th><th class="num">Wake</th><th class="num opt">Dozes</th><th class="num opt">Nights</th></tr></thead>
            <tbody>
              {[...weeks].reverse().slice(0, 12).map((w) => (
                <tr key={w.week}>
                  <td>{shortDate(w.week)}</td><td class="num">{fmt(w.score, 0)}</td><td class="num">{fmt(w.hours, 1)}</td><td class="num opt">{fmt(w.awake, 0)}</td>
                  <td class="num">{fmt(w.hrv, 0)}</td><td class="num">{fromEveningMinutes(w.bedtime)}</td><td class="num">{fromEveningMinutes(w.wake)}</td>
                  <td class="num opt">{w.dozeNights}</td><td class="num opt">{w.nights}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
