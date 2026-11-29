import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { fastEffect, fastHeadline, fastWeekly, fromEvening, clock, lastMealNights } from '../../calc/food';
import { SeriesChart } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed, tone } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { TimingCard } from './Timing';
import { Calendar, ViewSwitch, useCalendarView } from '../../ui/Calendar';

const shift = (a: number | null, b: number | null) => (a != null && b != null ? Math.round(a - b) : null);
const shiftText = (m: number | null) => (m == null ? '' : m === 0 ? 'about the same' : `${Math.abs(m)} min ${m < 0 ? 'earlier' : 'later'}`);

export function FastingTopic() {
  const { model } = useApp();
  const [cal, setCal] = useCalendarView('fasting');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  if (!model.cols.fields.fastHours) return <div class="card muted">No "Fast hours" column found in the Tracking tab.</div>;
  const s = model.settings;
  const goal = s.fastGoalHours;
  const today = todayIso();
  const h = fastHeadline(model.days, today, goal);
  const weeks = fastWeekly(model.days, goal);
  const recent = weeks.filter((w) => w.week >= addDays(today, -26 * 7) && w.fasts > 0);
  const effect = fastEffect(weeks);
  const nights = lastMealNights(model.days, model.oura.byDate, addDays(today, -180));
  const change = h.avg != null && h.prev != null ? h.avg - h.prev : null;
  const lm = shift(h.lastMeal, h.lastMealPrev);
  // Fast hours per day: the Fasts tab where it has them, else the Tracking column.
  const fastCal = new Map<string, number>();
  for (const d of model.days) { const v = d.f.fastHours; if (typeof v === 'number' && d.date >= addDays(today, -371)) fastCal.set(d.date, v); }
  for (const [d, v] of model.fastDaily) if (d >= addDays(today, -371)) fastCal.set(d, v);

  return (
    <>
      <div class="tiles wide">
        <Tile label="Average fast, last 7 days" value={fmt(h.avg, 1, 'h')} sub={`${signed(change, 1, 'h')} vs week before`} subClass={tone(change, false)} />
        <Tile label={`Fasts reaching ${goal} h`} value={`${h.hit} of ${h.count}`} sub={h.lastDate ? `last fast ended ${shortDate(h.lastDate)}` : 'No fasts yet'} />
        <Tile label="Typical last meal" value={fromEvening(h.lastMeal)} sub={shiftText(lm)} subClass={lm == null || lm === 0 ? '' : lm < 0 ? 'good' : 'bad'} />
        <Tile label="Typical break-fast" value={clock(h.breakFast)} sub={shiftText(shift(h.breakFast, h.breakFastPrev))} />
      </div>

      <Card title={cal ? 'Fasting, day by day' : 'Average fast each week'} right={<ViewSwitch calendar={cal} set={setCal} />} note={cal ? `Hours fasted each day against your ${goal} h goal. Long fasts are split across the days they ran.` : `Last 26 weeks. Faded weeks have under 4 fasts. Dashed line is your ${goal} h goal (set in Settings). Each fast counts on the day it ended.`}>
        {cal ? <Calendar label="Fasting calendar" values={fastCal} mode={{ kind: 'target', target: goal }} today={today} unit="h" format={(n) => n.toFixed(1)} /> : <SeriesChart
          label="Average fast per week"
          series={[{ name: 'Average fast', tone: 's1', kind: 'bars', points: recent.filter((w) => w.avg != null).map((w) => ({ x: dayX(w.week), y: w.avg!, faded: w.fasts < 4 })) }]}
          yLines={[{ y: goal }]}
          xFormat={xDate}
            xDates
          yFormat={(n) => n.toFixed(0)}
          unit="h"
          zero
          height={190}
        />}
      </Card>

      <TimingCard />

      <div class="two-col">
        <Card title="Fast length and the next week" note="Next week's change in average weight, by this week's average fast. Weeks with 4+ fasts and 4+ weigh-ins in both weeks.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Week's average fast</th><th class="num">Next week</th><th class="num">Weeks</th></tr></thead>
              <tbody>{effect.map((e) => <tr key={e.label}><td>{e.label}</td><td class={`num ${tone(e.change)}`}><b>{signed(e.change, 2, 'kg')}</b></td><td class="num">{e.weeks}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
        <Card title="Last meal and that night" note="Last 6 months. The night that followed the last meal, from Oura.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Last meal</th><th class="num">Sleep</th><th class="num">Awake</th><th class="num">Low HR</th><th class="num">Nights</th></tr></thead>
              <tbody>{nights.map((n) => <tr key={n.label}><td>{n.label}</td><td class="num">{fmt(n.sleep, 0)}</td><td class="num">{fmt(n.awake, 0)}</td><td class="num">{fmt(n.lowestHr, 0)}</td><td class="num">{n.nights}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title="Week by week">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Week of</th><th class="num">Average</th><th class="num">Fasts</th><th class="num">{goal} h+</th><th class="num">Avg kg</th></tr></thead>
            <tbody>{[...recent].reverse().slice(0, 12).map((w) => <tr key={w.week}><td>{shortDate(w.week)}</td><td class="num">{fmt(w.avg, 1)}</td><td class="num">{w.fasts}</td><td class="num">{w.hit}</td><td class="num">{fmt(w.kg, 1)}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
