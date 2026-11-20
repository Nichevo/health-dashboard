import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { clock, coffeeNights, drinksByDay, drinksHeadline, drinksWeekly } from '../../calc/food';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed, tone } from '../../ui/format';
import { Card, RangePicker, dayX, useChartRange, xDate } from './common';
import { NoTab } from './foodCommon';
import { alcoholNights, caffeineNights, drinkTrend, lastDays, type DrinkNightRow } from '../../calc/drinks';

function NightTable({ first, rows }: { first: string; rows: DrinkNightRow[] }) {
  return (
    <div class="table-wrap">
      <table class="data">
        <thead><tr><th>{first}</th><th class="num">Sleep</th><th class="num">Latency</th><th class="num">HRV</th><th class="num">Nights</th></tr></thead>
        <tbody>{rows.map((n) => <tr key={n.label}><td>{n.label}</td><td class="num">{fmt(n.sleep, 0)}</td><td class="num">{fmt(n.latency, 0)}</td><td class="num">{fmt(n.hrv, 0)}</td><td class="num">{n.nights}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

const L = (ml: number | null) => (ml == null ? '–' : ml >= 1000 ? `${(ml / 1000).toFixed(1)} L` : `${Math.round(ml)} ml`);
const minShift = (a: number | null, b: number | null) => (a != null && b != null ? Math.round(a - b) : null);

/** Caffeine and alcohol over any range: by day up to a month, by week beyond. */
function CaffeineAlcohol({ days }: { days: ReturnType<typeof drinksByDay> }) {
  const { model } = useApp();
  const range = useChartRange('1Y');
  if (!model) return null;
  const today = todayIso();
  const weekly = !range.daily;
  const pts = drinkTrend(days, model.byDate, range.from(today), weekly).filter((p) => !weekly || p.days >= 3);
  const gap = weekly ? 14 : 2;
  const bedLabel = model.settings.drinks.bedtime;
  const caf: Series[] = [
    { name: 'Caffeine a day', tone: 's2', kind: 'line', points: pts.map((p) => ({ x: dayX(p.date), y: p.caffeine })), gap, withDots: range.daily },
    { name: `Still active at ${bedLabel}`, tone: 's3', kind: 'line', dashed: true, points: pts.filter((p) => p.atBed != null).map((p) => ({ x: dayX(p.date), y: p.atBed as number })), gap },
  ];
  const anyAlc = pts.some((p) => p.alcohol > 0);
  const alc: Series[] = [{ name: weekly ? 'Standard drinks a week' : 'Standard drinks', tone: 's4', kind: 'bars', points: pts.map((p) => ({ x: dayX(p.date), y: weekly ? Math.round((p.alcohol / p.days) * 7 * 10) / 10 : p.alcohol })) }];
  const aDays = pts.reduce((a, p) => a + p.alcoholDays, 0);
  const logged = pts.reduce((a, p) => a + p.days, 0);
  return (
    <>
      <Card title="Caffeine over time" right={<RangePicker id={range.id} setId={range.setId} />}
        note={weekly ? 'Weekly average of logged days (weeks with 3+ days). Dashed: caffeine still active at bedtime, with a 5 h half-life.' : 'Each logged day. Dashed: caffeine still active at bedtime, with a 5 h half-life.'}>
        <SeriesChart label="Caffeine per day over time" series={caf} xFormat={xDate} xDates yFormat={(n) => n.toFixed(0)} unit="mg" zero height={190} />
        <Legend items={caf.map((x) => ({ name: x.name, tone: x.tone }))} />
      </Card>
      <Card title="Alcohol over time" note={`${aDays} alcohol days out of ${logged} logged days in this range.${weekly ? ' Weekly totals, scaled to 7 days when a week has gaps.' : ''} A standard drink is 10 g of alcohol.`}>
        {anyAlc
          ? <SeriesChart label="Standard drinks of alcohol over time" series={alc} xFormat={xDate} xDates yFormat={(n) => n.toFixed(1)} unit="std" zero height={160} />
          : <div class="small muted">No alcohol logged in this range.</div>}
      </Card>
    </>
  );
}

export function DrinksTopic() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  if (!model.food.drinks.length) return <NoTab name={s.tabs.drinks} what="drinks" />;
  const today = todayIso();
  const days = drinksByDay(model.food.drinks);
  const h = drinksHeadline(days, today);
  const weeks = drinksWeekly(days, addDays(today, -26 * 7));
  const nights = coffeeNights(days, model.oura.byDate, addDays(today, -180));
  const goal = s.drinks.goalMl;
  const recent = lastDays(days, today, 14);
  const past = recent.filter((d) => d.date < today && d.total != null);
  const hit = past.filter((d) => (d.total as number) >= goal).length;
  const week = lastDays(days, addDays(today, -1), 7).filter((d) => d.caffeine != null);
  const cafWeek = week.length ? week.reduce((a, d) => a + (d.caffeine as number), 0) / week.length : null;
  const month = lastDays(days, today, 30).filter((d) => d.alcohol != null);
  const alcDays = month.filter((d) => (d.alcohol as number) > 0);
  const alcTotal = Math.round(alcDays.reduce((a, d) => a + (d.alcohol as number), 0) * 10) / 10;
  const cafRows = caffeineNights(days, model.oura.byDate, addDays(today, -180));
  const alcRows = alcoholNights(days, model.oura.byDate, addDays(today, -365));
  const anyAlcohol = alcRows.slice(1).some((r) => r.nights > 0);
  const kinds: { k: 'water' | 'coffee' | 'tea' | 'other'; name: string; tone: Series['tone'] }[] = [
    { k: 'water', name: 'Water', tone: 's1' },
    { k: 'coffee', name: 'Coffee', tone: 's2' },
    { k: 'tea', name: 'Tea', tone: 's3' },
    { k: 'other', name: 'Other', tone: 'muted' },
  ];
  const series: Series[] = kinds.map((x) => ({ name: x.name, tone: x.tone, kind: 'bars', points: weeks.map((w) => ({ x: dayX(w.week), y: w[x.k], faded: w.days < 4 })) }));
  const cs = minShift(h.lastCoffee, h.lastCoffeePrev);
  const ds = minShift(h.lastDrink, h.lastDrinkPrev);
  const dTotal = h.total != null && h.totalPrev != null ? h.total - h.totalPrev : null;
  const dWater = h.water != null && h.waterPrev != null ? h.water - h.waterPrev : null;

  return (
    <>
      <div class="tiles wide">
        <Tile label="Drinks a day, last 7" value={L(h.total)} sub={`${signed(dTotal, 0, 'ml')} vs week before · through ${shortDate(h.through)}`} subClass={tone(dTotal, false)} />
        <Tile label="Water a day" value={L(h.water)} sub={`${signed(dWater, 0, 'ml')} vs week before`} subClass={tone(dWater, false)} />
        <Tile label="Coffee a day" value={L(h.coffee)} sub={`last coffee ${clock(h.lastCoffee)}${cs ? `, ${Math.abs(cs)} min ${cs < 0 ? 'earlier' : 'later'}` : ''}`} subClass={cs == null || cs === 0 ? '' : cs < 0 ? 'good' : 'bad'} />
        <Tile label="After 20:00" value={L(h.after20)} sub={`last drink ${clock(h.lastDrink)}${ds ? `, ${Math.abs(ds)} min ${ds < 0 ? 'earlier' : 'later'}` : ''}`} />
      </div>

      <div class="tiles wide">
        <Tile label="Goal reached, last 14" value={`${hit} of ${past.length}`} sub={`days at ${(goal / 1000).toFixed(1)} L or more`} />
        <Tile label="Caffeine a day, last 7" value={cafWeek == null ? '–' : `${Math.round(cafWeek / 10) * 10} mg`} sub={`from the mg per drink in Settings`} />
        <Tile label="Alcohol days, last 30" value={`${alcDays.length}`} sub={alcDays.length ? `${alcTotal} standard drinks in all` : 'none logged'} />
      </div>

      <Card title="Last 14 days" note={`Each day's drinks against your ${(goal / 1000).toFixed(1)} L goal (the line). Today is still filling.`}>
        <SeriesChart label="Drinks per day for the last 14 days with the goal line"
          series={[{ name: 'Drinks', tone: 's1', kind: 'bars', points: recent.filter((d) => d.total != null).map((d) => ({ x: dayX(d.date), y: d.total as number, faded: (d.total as number) < goal })) }]}
          yLines={[{ y: goal, label: 'goal' }]} xFormat={xDate} xDates yFormat={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}L` : n.toFixed(0))} unit="ml" zero height={170} />
      </Card>

      <CaffeineAlcohol days={days} />

      <Card title="What you drink a day" note={`Weekly, per logged day, from the ${s.tabs.drinks} tab. Faded weeks have under 4 logged days. Times are when drinks were logged.`}>
        <SeriesChart label="Drinks per day each week, by type" series={series} stack xFormat={xDate}
            xDates yFormat={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}L` : n.toFixed(0))} unit="ml" height={200} />
        <Legend items={kinds.map((x) => ({ name: x.name, tone: x.tone, kind: 'bar' as const }))} />
      </Card>

      <div class="two-col">
        <Card title="Evening drinking" note="ml from 20:00 each week, per logged day.">
          <SeriesChart
            label="Millilitres after 20:00 per day, each week"
            series={[{ name: 'After 20:00', tone: 's3', kind: 'bars', points: weeks.map((w) => ({ x: dayX(w.week), y: w.after20, faded: w.days < 4 })) }]}
            xFormat={xDate}
            xDates
            yFormat={(n) => n.toFixed(0)}
            unit="ml"
            zero
            height={170}
          />
        </Card>
        <Card title="Caffeine and that night" note="Last 6 months, by caffeine that day. Latency is minutes to fall asleep.">
          <NightTable first="Caffeine that day" rows={cafRows} />
        </Card>
        {anyAlcohol && (
          <Card title="Alcohol and that night" note="Last 12 months. Standard drinks are 10 g of alcohol each.">
            <NightTable first="That day" rows={alcRows} />
          </Card>
        )}
        <Card title="Last coffee and that night" note="Last 6 months. Latency is minutes to fall asleep.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Last coffee</th><th class="num">Sleep</th><th class="num">Latency</th><th class="num">Awake</th><th class="num">Nights</th></tr></thead>
              <tbody>{nights.map((n) => <tr key={n.label}><td>{n.label}</td><td class="num">{fmt(n.sleep, 0)}</td><td class="num">{fmt(n.latency, 0)}</td><td class="num">{fmt(n.awake, 0)}</td><td class="num">{n.nights}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
