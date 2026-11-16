import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { READ_LABEL, bigDayChain, bigDayCost, bigDayTriggers, containerByDay, foodsToWatch, isFullDay, portionTrend, portionWeekly, portionWindow, usualPortions } from '../../calc/food';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { NoTab, pct } from './foodCommon';

const TONES: Series['tone'][] = ['s1', 's2', 's3', 's4', 's5'];
const SINCE = [
  { id: '90 d', days: 90 },
  { id: '1 yr', days: 365 },
  { id: 'All', days: 0 },
];

export function PortionsTopic() {
  const { model } = useApp();
  const [since, setSince] = useState('All');
  const [watch, setWatch] = useState('90 d');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const food = model.food;
  if (!food.portions.length) return <NoTab name={s.tabs.portions} what="portion control" />;
  if (!food.days.length) return <NoTab name={s.tabs.foodDaily} what="portion control" />;
  const today = todayIso();
  const container = containerByDay(food.portions, food.patterns);
  const usual = usualPortions(food.portions, food.patterns);
  const lastFull = [...food.days].reverse().find(isFullDay)?.date ?? today;
  const end = lastFull < today ? lastFull : today;
  const win = (e: string, n = 28) => portionWindow(food.days, container, food.portions, usual, addDays(e, -(n - 1)), e, s.bigDayKcal);
  const now = win(end);
  const before = win(addDays(end, -28));
  const hasBase = !!(s.baselineStart && s.baselineEnd);
  const base = hasBase ? portionWindow(food.days, container, food.portions, usual, s.baselineStart!, s.baselineEnd!, s.bigDayKcal) : null;
  const trend = portionTrend(now.kcal, before.kcal, base?.kcal ?? null);
  const perWeek = (w: { bigDays: number; fullDays: number } | null) => (w && w.fullDays ? (w.bigDays / w.fullDays) * 7 : null);

  const weeks = portionWeekly(food.days, container, addDays(end, -26 * 7), s.bigDayKcal);
  const totals = new Map<string, number>();
  for (const w of weeks) for (const [g, k] of Object.entries(w.byGroup)) totals.set(g, (totals.get(g) ?? 0) + k);
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const shown = top.slice(0, 4);
  const series: Series[] = [...shown, 'Everything else'].map((g, i) => ({
    name: g,
    tone: i < 4 ? TONES[i] : 'muted',
    kind: 'bars',
    points: weeks.map((w) => ({ x: dayX(w.week), y: i < 4 ? w.byGroup[g] ?? 0 : Object.entries(w.byGroup).filter(([k]) => !shown.includes(k)).reduce((a, [, v]) => a + v, 0) })),
  }));

  const watchFrom = (() => { const d = SINCE.find((x) => x.id === watch)!.days; return d ? addDays(today, -d) : '0000-00-00'; })();
  const foods = foodsToWatch(food.portions, food.patterns, usual, watchFrom);
  const costFrom = (() => { const d = SINCE.find((x) => x.id === since)!.days; return d ? addDays(today, -d) : '0000-00-00'; })();
  const cost = bigDayCost(food.days, container, model.byDate, costFrom, s.bigDayKcal);
  const chain = bigDayChain(food.byDate, container, costFrom, s.bigDayKcal);
  const triggers = bigDayTriggers(food.days, container, model.oura.byDate, costFrom, s.bigDayKcal);
  const switcher = (val: string, set: (v: string) => void, label: string) => (
    <div class="seg" role="group" aria-label={label}>{SINCE.map((p) => <button key={p.id} aria-pressed={val === p.id ? 'true' : 'false'} onClick={() => set(p.id)}>{p.id}</button>)}</div>
  );

  return (
    <>
      <div class="tiles wide">
        <Tile label="Container foods, last 28 days" value={`${fmt(now.kcal, 0)} kcal`} sub={`a day · 28 before ${fmt(before.kcal, 0)}${base ? ` · base ${fmt(base.kcal, 0)}` : ''}`} />
        <Tile label="Trend" value={trend.label} sub={`${signed(trend.vsBefore != null ? trend.vsBefore * 100 : null, 0, '%')} vs 28 days before${trend.vsBase != null ? ` · ${signed(trend.vsBase * 100, 0, '%')} vs base` : ''}`} subClass={trend.label === 'Rising' || trend.label === 'Above usual' ? 'bad' : trend.label === 'Below usual' ? 'good' : ''} />
        <Tile label="Big days, last 28" value={`${now.bigDays}`} sub={`${fmt(perWeek(now), 1)} a week${base ? ` · base ${fmt(perWeek(base), 1)}` : ''}`} />
        <Tile label="Went back / over usual" value={`${now.wentBack} / ${now.overUsual}`} sub={`days, of ${now.fullDays} fully logged`} />
        <Tile label="Cream coffee, last 28" value={`${fmt(now.cream, 0)} kcal`} sub={`a day${base ? ` · base ${fmt(base.cream, 0)}` : ''}`} />
        <Tile label="Days not fully logged" value={`${28 - now.fullDays}`} sub={`of 28, through ${shortDate(end)}`} />
      </div>

      <Card title="Container foods each week" note={`kcal per fully logged day, last 26 weeks. Weeks with under 3 logged days are left out. A big day is ${s.bigDayKcal}+ kcal from these foods; cream coffee is never counted. Patterns and groups come from the ${s.tabs.portions} tab.`}>
        <SeriesChart label="Container-food kcal per day each week, by group" series={series} stack xFormat={xDate}
            xDates yFormat={(n) => n.toFixed(0)} unit="kcal" height={210} yLines={base?.kcal ? [{ y: Math.round(base.kcal), label: 'base' }] : []} />
        <Legend items={series.map((x) => ({ name: x.name, tone: x.tone, kind: 'bar' as const }))} />
      </Card>

      <Card title="Foods to watch" right={switcher(watch, setWatch, 'Foods to watch period')} note="Foods on 3+ days, by total kcal. Usual is the food's middle day over all its days (once it has 5). Over usual is a day above 1.5× that.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Food</th><th class="opt">Group</th><th class="num">Days</th><th class="num">Usual</th><th class="num opt">Average</th><th class="num">Largest</th><th class="num">Over</th><th class="num opt">Back</th></tr></thead>
            <tbody>
              {foods.map((f) => (
                <tr key={f.food}><td>{f.food}</td><td class="opt muted">{f.group}</td><td class="num">{f.days}</td><td class="num">{fmt(f.usual, 0)}</td><td class="num opt">{fmt(f.avg, 0)}</td><td class="num">{fmt(f.largest, 0)}</td><td class="num">{f.overDays}</td><td class="num opt">{f.backDays}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="What a big day costs" right={switcher(since, setSince, 'Period')} note="Big days against other fully logged days. Clear means the gap is more than twice its uncertainty; needs 5+ days each side.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>After a big day</th><th class="num">Big</th><th class="num">Other</th><th class="num">Gap</th><th class="num">Read</th></tr></thead>
            <tbody>
              {([
                ['Weight to next morning (kg)', cost.nextMorning, 2],
                ['Weight to 3 mornings later (kg)', cost.threeMornings, 2],
                ['Ketosis next morning', cost.ketosis, 1],
              ] as const).map(([l, d, dp]) => (
                <tr key={l}><td>{l} <span class="muted small">({d.n[0]} vs {d.n[1]})</span></td><td class="num">{signed(d.a, dp)}</td><td class="num">{signed(d.b, dp)}</td><td class="num"><b>{signed(d.diff, dp)}</b></td><td class="num">{READ_LABEL[d.read]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div class="two-col">
        <Card title="Does one big day lead to another?" note="Back-to-back fully logged days only.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>The next day</th><th class="num">After a big day</th><th class="num">After others</th></tr></thead>
              <tbody>
                <tr><td>Share that were big</td><td class="num"><b>{pct(chain.afterBig.bigShare)}</b></td><td class="num">{pct(chain.afterOther.bigShare)}</td></tr>
                <tr><td>Container kcal</td><td class="num">{fmt(chain.afterBig.container, 0)}</td><td class="num">{fmt(chain.afterOther.container, 0)}</td></tr>
                <tr><td>Total kcal</td><td class="num">{fmt(chain.afterBig.kcal, 0)}</td><td class="num">{fmt(chain.afterOther.kcal, 0)}</td></tr>
                <tr><td>Days</td><td class="num">{chain.afterBig.days}</td><td class="num">{chain.afterOther.days}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="What comes before a big day" note="Share of fully logged days that were big. Groups under 10 days are too small to read.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Before</th><th class="num">Big</th><th class="num">Days</th></tr></thead>
              <tbody>{triggers.map((t) => <tr key={t.label}><td>{t.label}</td><td class="num"><b>{pct(t.share)}</b></td><td class="num">{t.days}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
