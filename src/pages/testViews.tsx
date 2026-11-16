import type { IsoDate } from '../data/dates';
import { todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { RULE_LABELS, type Rule, type TestDef } from '../data/tests';
import { TRACKING_FIELDS } from '../data/fields';
import { FOOD_SOURCES, OURA_SOURCES } from '../calc/testEngine';
import { RECOVERY, evaluateAlert, evaluateEvent, illness, seasonal, supplementMarkers, type AlertResult, type EventResult } from '../calc/testKinds';
import { READ_LABEL } from '../calc/food';
import { LineChart } from '../ui/LineChart';
import { Tile } from '../ui/Tile';
import { fmt, shortDate, signed } from '../ui/format';

// Views for event, alert, history and planned tests. Compare tests are in Tests.tsx.

// Plain names for Oura values that aren't offered as test sources.
const EXTRA_LABELS: Record<string, string> = {
  'oura.lowestHr': 'Lowest overnight heart rate',
  'oura.hrv': 'HRV',
  'oura.awakeMin': 'Minutes awake',
  'oura.readiness': 'Readiness',
  'oura.sleepHours': 'Hours asleep',
  'food.containerKcal': 'Container-food calories',
};

export function sourceLabel(id: string): string {
  const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  if (kind === 'supp') return key;
  if (EXTRA_LABELS[key]) return EXTRA_LABELS[key];
  if (key === 'oura.sleepScore') return 'Sleep score';
  if (kind === 'ex') return 'Any strength exercise';
  return OURA_SOURCES.find((o) => o.key === key)?.label ?? FOOD_SOURCES.find((o) => o.key === key)?.label ?? TRACKING_FIELDS.find((f) => f.key === key)?.label ?? key;
}

const FLAGS = new Set(FOOD_SOURCES.filter((f) => f.kind === 'flag').map((f) => `field:${f.key}`).concat(['field:oura.eveningWalk', 'field:oura.doze']));

export const ruleText = (t: Pick<TestDef, 'testRule' | 'testValue' | 'testSource'>) => {
  // Yes/no values read better as "yes" or "no" than "at least 1" / "below 1".
  if (FLAGS.has(t.testSource) && t.testValue === '1') return t.testRule === 'at_least' ? '(yes)' : t.testRule === 'below' ? '(no)' : '';
  return t.testRule ? `${RULE_LABELS[t.testRule as Rule]}${t.testValue && t.testRule !== 'marked' ? ` ${t.testValue}` : ''}` : '';
};
const per = (n: number, unit: string) => `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`;

const fmtAlert = (_a: AlertResult, v: number | null) => fmt(v, Math.abs(v ?? 0) >= 100 ? 0 : 1);
const changeText = (a: AlertResult) => (a.change == null ? '–' : a.pct ? `${signed(a.change, 0)}%` : signed(a.change, 1));

/** What the list card shows for a test that isn't a compare test. */
export function cardInfo(t: TestDef, model: Model, today: IsoDate): { pill: string; pillClass: string; sub: string; progress?: { pct: number; label: string } } {
  if (t.kind === 'event') {
    const r = evaluateEvent(t, model.byDate, today);
    const rec = RECOVERY.find((x) => x.id === t.outcome);
    return {
      pill: r.status === 'not_started' ? (t.start && t.start > today ? `Starts ${shortDate(t.start)}` : 'No events yet') : r.status === 'enough' ? 'Enough data' : `${r.counted} of ${r.target} events`,
      pillClass: r.status === 'enough' ? 'strong' : '',
      sub: `${rec?.label ?? t.outcome} · event`,
      progress: r.events.length ? { pct: Math.min(1, r.counted / r.target), label: r.avgDays != null ? `avg ${fmt(r.avgDays, 1)} ${rec?.unit ?? 'days'}` : 'waiting' } : undefined,
    };
  }
  if (t.kind === 'alert') {
    const a = evaluateAlert(t, model.byDate, today);
    return {
      pill: a.state === 'rising' ? 'Rising' : a.state === 'quiet' ? 'Quiet' : 'No data',
      pillClass: a.state === 'rising' ? 'bad' : a.state === 'quiet' ? 'good' : '',
      sub: `${sourceLabel(t.testSource)}: ${fmtAlert(a, a.now)} vs ${fmtAlert(a, a.before)} · early warning`,
    };
  }
  if (t.kind === 'history') return { pill: 'Answer ready', pillClass: 'good', sub: t.notes || 'From the years in your sheet' };
  return { pill: t.status || 'Planned', pillClass: '', sub: t.notes };
}

export function EventView({ t, model }: { t: TestDef; model: Model }) {
  const today = todayIso();
  const r: EventResult = evaluateEvent(t, model.byDate, today);
  const rec = RECOVERY.find((x) => x.id === t.outcome);
  const unit = rec?.unit ?? 'days';
  const done = r.events.filter((e) => !e.waiting && e.days != null).map((e) => e.days!);
  return (
    <>
      <div class="small muted">
        An event test counts how long you take to get back after something happens. Event: {sourceLabel(t.testSource)} {ruleText(t)}. Recovery: {rec?.label.toLowerCase() ?? t.outcome}, up to 7. A new event while still recovering counts as part of the first.
      </div>
      <div class="tiles">
        <Tile label="Events so far" value={`${r.counted} of ${r.target}`} sub={r.status === 'enough' ? 'enough for an answer' : `target ${r.target}, then an answer`} />
        <Tile label={`${unit[0].toUpperCase()}${unit.slice(1)} to recover`} value={fmt(r.avgDays, 1)} sub="average" />
        <Tile label="Longest" value={done.length ? String(Math.max(...done)) : '–'} sub={unit} />
        <Tile label="Not back in 7" value={String(r.notBack)} sub="events" />
      </div>
      <div class="card">
        <h2>Each event</h2>
        {r.events.length ? (
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Event</th><th>Back in</th></tr></thead>
            <tbody>{r.events.map((e) => <tr key={e.date}><td>{shortDate(e.date)}</td><td>{e.waiting ? 'waiting' : e.days == null ? 'not in 7' : per(e.days, unit)}</td></tr>)}</tbody>
          </table></div>
        ) : <p class="muted">{t.start && t.start > today ? `Starts ${shortDate(t.start)}.` : 'No events in the test period yet.'}</p>}
      </div>
    </>
  );
}

export function AlertView({ t, model }: { t: TestDef; model: Model }) {
  const a = evaluateAlert(t, model.byDate, todayIso());
  const roll = a.series.map((s, i) => {
    const w = a.series.slice(Math.max(0, i - 6), i + 1).map((x) => x.value).filter((v): v is number => v != null);
    return { date: s.date, dot: s.value, line: w.length ? w.reduce((x, y) => x + y, 0) / w.length : null };
  });
  const dir = t.better === 'higher' ? 'drops' : 'rises';
  return (
    <>
      <div class="small muted">Runs all the time: the last 28 full days against the 28 before. It turns Rising when {sourceLabel(t.testSource).toLowerCase()} {dir} by {a.limit} or more, and shows on Today until it settles.</div>
      <div class="tiles">
        <Tile label="Last 28 days" value={fmtAlert(a, a.now)} sub={`vs ${fmtAlert(a, a.before)} the 28 before`} />
        <Tile label="Change" value={changeText(a)} sub={`limit ${a.limit}`} subClass={a.state === 'rising' ? 'bad' : undefined} />
      </div>
      <div class="card">
        <h2>The last 56 days</h2>
        <LineChart label={`${sourceLabel(t.testSource)}, last 56 days`} points={roll} height={190} />
        <div class="small muted">Dots are days, the line is a 7-day average. The first 28 days are the "before" window.</div>
      </div>
    </>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function HistoryView({ t, model }: { t: TestDef; model: Model }) {
  const oura = model.oura.days;
  if (t.outcome === 'seasonal') {
    const s = seasonal(oura);
    const scored = s.rows.filter((r) => r.sleep != null);
    const best = scored.length ? scored.reduce((a, b) => (b.sleep! > a.sleep! ? b : a)) : null;
    const worst = scored.length ? scored.reduce((a, b) => (b.sleep! < a.sleep! ? b : a)) : null;
    return (
      <>
        <div class="small muted">Average by calendar month, {shortDate(s.from)} to {shortDate(s.to)}, from the Oura Daily tab. In New Zealand, June to August is winter.</div>
        <div class="tiles">
          <Tile label="Best month for sleep" value={best ? MONTHS[best.month - 1] : '–'} sub={best ? `score ${fmt(best.sleep, 0)}` : ''} />
          <Tile label="Worst month" value={worst ? MONTHS[worst.month - 1] : '–'} sub={worst ? `score ${fmt(worst.sleep, 0)}` : ''} />
        </div>
        <div class="card"><div class="table-wrap"><table class="data">
          <thead><tr><th>Month</th><th>Sleep</th><th>HRV</th><th>Stress min</th><th class="opt">Nights</th></tr></thead>
          <tbody>{s.rows.map((r) => <tr key={r.month}><td>{MONTHS[r.month - 1]}</td><td>{fmt(r.sleep, 0)}</td><td>{fmt(r.hrv, 0)}</td><td>{fmt(r.stress, 0)}</td><td class="opt">{r.nights}</td></tr>)}</tbody>
        </table></div></div>
      </>
    );
  }
  if (t.outcome === 'illness') {
    const th = Number(t.testValue) || 0.5;
    const r = illness(oura, th);
    return (
      <>
        <div class="small muted">Nights with skin temperature {th} °C or more above your normal (Oura). For the first night of each run: lowest heart rate and HRV in the 3 nights before, against the 4 weeks before that.</div>
        <div class="tiles">
          <Tile label="Warm runs" value={String(r.episodes.length)} sub="since Oura started" />
          <Tile label="Lowest HR, 3 nights before" value={signed(r.hrChange, 1, ' bpm')} sub="vs the 4 weeks before" />
          <Tile label="HRV, 3 nights before" value={signed(r.hrvChange, 1, ' ms')} sub="vs the 4 weeks before" />
        </div>
        <div class="card"><h2>Most recent</h2><div class="table-wrap"><table class="data">
          <thead><tr><th>Night</th><th>Temp</th><th>HR before</th><th>HRV before</th></tr></thead>
          <tbody>{r.episodes.slice(0, 12).map((e) => <tr key={e.date}><td>{shortDate(e.date)}</td><td>+{fmt(e.temp, 1)}</td><td>{signed(e.hrChange, 1)}</td><td>{signed(e.hrvChange, 1)}</td></tr>)}</tbody>
        </table></div></div>
      </>
    );
  }
  if (t.outcome === 'supplement_markers') {
    const col = t.testSource.replace(/^supp:/, '') || 'Antihistamine';
    const r = supplementMarkers(model.days, model.oura.byDate, col);
    return (
      <>
        <div class="small muted">{col} days against other days since you first marked it ({shortDate(r.since)}): {r.taken} days vs {r.not}. Plain averages; a lead to test, not a finding.</div>
        <div class="card"><div class="table-wrap"><table class="data">
          <thead><tr><th>Measure</th><th>{col} days</th><th>Other days</th><th>Read</th></tr></thead>
          <tbody>{r.rows.map((x) => <tr key={x.label}><td>{x.label}</td><td>{fmt(x.taken, 1)}</td><td>{fmt(x.not, 1)}</td><td>{READ_LABEL[x.read]}</td></tr>)}</tbody>
        </table></div></div>
      </>
    );
  }
  return <div class="card muted">{t.notes || 'This question has no calculation yet.'}</div>;
}
