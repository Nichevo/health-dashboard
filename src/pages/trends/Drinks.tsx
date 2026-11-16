import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { clock, coffeeNights, drinksByDay, drinksHeadline, drinksWeekly } from '../../calc/food';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed, tone } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { NoTab } from './foodCommon';

const L = (ml: number | null) => (ml == null ? '–' : ml >= 1000 ? `${(ml / 1000).toFixed(1)} L` : `${Math.round(ml)} ml`);
const minShift = (a: number | null, b: number | null) => (a != null && b != null ? Math.round(a - b) : null);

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
