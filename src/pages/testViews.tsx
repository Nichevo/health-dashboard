import { useMemo } from 'preact/hooks';
import type { IsoDate } from '../data/dates';
import { helpsHref } from './sizeViews';
import { addDays, todayIso } from '../data/dates';
import { otherEffects, type Answer, type Effect } from '../calc/answers';
import type { Model } from '../data/store';
import { RULE_LABELS, type Rule, type TestDef } from '../data/tests';
import { DEFAULT_EXERCISES, TRACKING_FIELDS } from '../data/fields';
import { TIME_FIELD } from '../data/timeSpent';
import { FOOD_SOURCES, OURA_SOURCES, dateList, timeLabel } from '../calc/testEngine';
import { RECOVERY, evaluateAlert, evaluateEvent, illness, seasonal, supplementMarkers, type AlertResult, type EventResult, type MarkerRow } from '../calc/testKinds';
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
  if (kind === 'supp' || kind === 'days') return key;
  if (EXTRA_LABELS[key]) return EXTRA_LABELS[key];
  if (key === 'oura.sleepScore') return 'Sleep score';
  if (key.startsWith(TIME_FIELD)) return timeLabel(key.slice(TIME_FIELD.length));
  if (kind === 'ex') return key === 'any' ? 'Any strength exercise' : DEFAULT_EXERCISES.find((e) => e.key === key)?.label ?? key;
  if (kind === 'dow') return 'Weekend';
  if (kind === 'event') return `After ${key.toLowerCase()}`;
  return OURA_SOURCES.find((o) => o.key === key)?.label ?? FOOD_SOURCES.find((o) => o.key === key)?.label ?? TRACKING_FIELDS.find((f) => f.key === key)?.label ?? key;
}

const FLAGS = new Set(FOOD_SOURCES.filter((f) => f.kind === 'flag').map((f) => `field:${f.key}`).concat(['field:oura.eveningWalk', 'field:oura.doze']));

export const ruleText = (t: Pick<TestDef, 'testRule' | 'testValue' | 'testSource'>) => {
  // Yes/no values read better as "yes" or "no" than "at least 1" / "below 1".
  if (FLAGS.has(t.testSource) && t.testValue === '1') return t.testRule === 'at_least' ? '(yes)' : t.testRule === 'below' ? '(no)' : '';
  if (t.testRule === 'on_dates') return `on ${dateList(t.testValue).map((d) => shortDate(d)).join(', ')}`;
  return t.testRule ? `${RULE_LABELS[t.testRule as Rule]}${t.testValue && t.testRule !== 'marked' ? ` ${t.testValue}` : ''}` : '';
};
const per = (n: number, unit: string) => `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`;

const fmtAlert = (_a: AlertResult, v: number | null) => fmt(v, Math.abs(v ?? 0) >= 100 ? 0 : 1);
const changeText = (a: AlertResult) => (a.change == null ? '–' : a.pct ? `${signed(a.change, 0)}%` : signed(a.change, 1));

/** What the list card shows for a test that isn't a compare test. */
export function cardInfo(t: TestDef, model: Model, today: IsoDate): { pill: string; pillClass: string; sub: string; progress?: { pct: number; label: string } } {
  if (t.kind === 'event') {
    const r = evaluateEvent(t, model.testByDate, today);
    const rec = RECOVERY.find((x) => x.id === t.outcome);
    return {
      pill: r.status === 'not_started' ? (t.start && t.start > today ? `Starts ${shortDate(t.start)}` : 'No events yet') : r.status === 'enough' ? 'Enough data' : `${r.counted} of ${r.target} events`,
      pillClass: r.status === 'enough' ? 'strong' : '',
      sub: `${rec?.label ?? t.outcome} · event`,
      progress: r.events.length ? { pct: Math.min(1, r.counted / r.target), label: r.avgDays != null ? `avg ${fmt(r.avgDays, 1)} ${rec?.unit ?? 'days'}` : 'waiting' } : undefined,
    };
  }
  if (t.kind === 'alert') {
    const a = evaluateAlert(t, model.testByDate, today);
    return {
      pill: a.state === 'rising' ? 'Rising' : a.state === 'maybe' ? 'Maybe' : a.state === 'quiet' ? 'Quiet' : 'No data',
      pillClass: a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : a.state === 'quiet' ? 'good' : '',
      sub: `${sourceLabel(t.testSource)}: ${fmtAlert(a, a.now)} vs ${fmtAlert(a, a.before)} · early warning`,
    };
  }
  if (t.kind === 'history') {
    const a = historyAnswer(t, model);
    return { pill: a.tone === 'info' ? 'No answer yet' : 'From history', pillClass: a.tone === 'info' ? '' : 'good', sub: t.notes || 'From your earlier years' };
  }
  return { pill: t.status || 'Planned', pillClass: '', sub: t.notes };
}

export function EventView({ t, model }: { t: TestDef; model: Model }) {
  const today = todayIso();
  const r: EventResult = evaluateEvent(t, model.testByDate, today);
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
  const a = evaluateAlert(t, model.testByDate, todayIso());
  const roll = a.series.map((s, i) => {
    const w = a.series.slice(Math.max(0, i - 6), i + 1).map((x) => x.value).filter((v): v is number => v != null);
    return { date: s.date, dot: s.value, line: w.length ? w.reduce((x, y) => x + y, 0) / w.length : null };
  });
  const dir = t.better === 'higher' ? 'drops' : 'rises';
  return (
    <>
      <div class="small muted">Runs all the time: the last 28 full days against the 28 before. It turns Rising when {sourceLabel(t.testSource).toLowerCase()} {dir} by {a.limit} or more and the app is at least 90% sure that's more than the usual swings, and shows on Today until it settles.{a.sure != null && (a.state === 'rising' || a.state === 'maybe') ? ` Now: ${Math.min(99, Math.round(a.sure * 100))}% sure.` : ''}</div>
      <div class="tiles">
        <Tile label="Last 28 days" value={fmtAlert(a, a.now)} sub={`vs ${fmtAlert(a, a.before)} the 28 before`} />
        <Tile label="Change" value={changeText(a)} sub={`limit ${a.limit}`} subClass={a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : undefined} />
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

/** The real answer for a history question, worked out from the sheet. */
export function historyAnswer(t: TestDef, model: Model): Answer {
  const oura = model.oura.days;
  const none = (why: string): Answer => ({ tone: 'info', tag: 'From your history', title: 'No answer yet', line: why, short: why });
  if (t.outcome === 'seasonal') {
    const s = seasonal(oura);
    const scored = s.rows.filter((r) => r.sleep != null && r.nights >= 10);
    if (scored.length < 6) return none('Needs at least 10 nights in 6 or more months of Oura sleep.');
    const best = scored.reduce((a, b) => (b.sleep! > a.sleep! ? b : a));
    const worst = scored.reduce((a, b) => (b.sleep! < a.sleep! ? b : a));
    const gap = best.sleep! - worst.sleep!;
    return {
      tone: gap >= 3 ? 'clear' : 'none',
      tag: 'From your history',
      title: gap >= 3 ? `You sleep best in ${MONTHS[best.month - 1]}, worst in ${MONTHS[worst.month - 1]}` : 'Sleep is about the same all year',
      line: `Average sleep score <b>${fmt(best.sleep, 0)}</b> in ${MONTHS[best.month - 1]} vs <b>${fmt(worst.sleep, 0)}</b> in ${MONTHS[worst.month - 1]}, ${shortDate(s.from)} ${s.from?.slice(0, 4)} to ${shortDate(s.to)} ${s.to?.slice(0, 4)}.`,
      short: gap >= 3 ? `Best ${MONTHS[best.month - 1]} · worst ${MONTHS[worst.month - 1]}, ${fmt(gap, 0)} points apart` : `About the same all year · ${fmt(gap, 0)} points between months`,
    };
  }
  if (t.outcome === 'illness') {
    const r = illness(oura, Number(t.testValue) || 0.5);
    if (r.episodes.length < 3) return none(`Only ${r.episodes.length} warm runs so far; needs 3.`);
    const warns = (r.hrChange ?? 0) >= 1 || (r.hrvChange ?? 0) <= -3;
    return {
      tone: warns ? 'clear' : 'none',
      tag: 'From your history',
      title: warns ? 'Your body gives a warning before you get sick' : 'No clear warning before you get sick',
      line: `Over ${r.episodes.length} warm runs, in the 3 nights before: lowest heart rate <b>${signed(r.hrChange, 1)} bpm</b>, HRV <b>${signed(r.hrvChange, 1)} ms</b>, against the 4 weeks before.`,
      short: `${warns ? 'Warning signs' : 'No clear signs'} · HR ${signed(r.hrChange, 1)}, HRV ${signed(r.hrvChange, 1)} before ${r.episodes.length} warm runs`,
    };
  }
  if (t.outcome === 'supplement_markers') {
    const col = t.testSource.replace(/^supp:/, '') || 'Antihistamine';
    const r = supplementMarkers(model.days, model.oura.byDate, col);
    if (!r.since) return none(`${col} has never been marked.`);
    const found = r.rows.filter((x) => x.read === 'clear' || x.read === 'leaning');
    const dp = (x: MarkerRow) => (Math.abs(x.taken ?? 0) >= 20 ? 0 : 1);
    if (!found.length) {
      const few = r.rows.every((x) => x.read === 'few');
      return { tone: few ? 'info' : 'none', tag: 'From your history', title: few ? 'Too few days to tell' : `No clear marker on ${col.toLowerCase()} days`, line: `${r.taken} ${col.toLowerCase()} days vs ${r.not} other days since ${shortDate(r.since)} ${r.since.slice(0, 4)}.`, short: few ? `Too few days · ${r.taken} ${col.toLowerCase()} days` : `No clear marker · ${r.taken} vs ${r.not} days` };
    }
    const top = found[0];
    return {
      tone: top.read === 'clear' ? 'clear' : 'lean',
      tag: 'From your history',
      title: `${col} days show different ${found.map((x) => x.label.toLowerCase()).join(', ')}`,
      line: found.map((x) => `${x.label} <b>${fmt(x.taken, dp(x))}</b> vs <b>${fmt(x.not, dp(x))}</b>`).join('; ') + ` (${r.taken} vs ${r.not} days).`,
      sub: 'Plain averages: a marker to watch, not proof of cause.',
      short: `${READ_LABEL[top.read]} · ${lcFirstV(top.label)} ${fmt(top.taken, dp(top))} vs ${fmt(top.not, dp(top))}`,
    };
  }
  return none(t.notes || 'This question has no calculation yet.');
}

const lcFirstV = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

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

// ---------- answers ----------

/** Renders an answer line, bolding the <b>…</b> parts. Text only: nothing is parsed as HTML. */
export function AnswerText({ text }: { text: string }) {
  const parts = text.split(/<b>(.*?)<\/b>/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</>;
}

export function AnswerBanner({ a }: { a: Answer }) {
  return (
    <div class={`answer ${a.tone}`} role="status">
      <div class="tag">{a.tag}</div>
      <div class="title">{a.title}</div>
      <div class="line"><AnswerText text={a.line} /></div>
      {a.sub && <div class="sub">{a.sub}</div>}
    </div>
  );
}

const READ_WORD = (e: Effect) => (e.verdict === 'better' ? (e.strong ? 'Better' : 'Leaning better') : e.verdict === 'worse' ? (e.strong ? 'Worse' : 'Leaning worse') : !e.hist && e.read === 'few' ? 'Too few' : '–');

/** "Leaning better: HRV +2.1" chips for the list card: up to 3 side effects, surest first. */
export function alsoEffects(rows: Effect[], max = 3): Effect[] {
  return rows.filter((e) => !e.main && e.verdict).slice(0, max);
}

const effDp = (e: Effect) => {
  const big = [e.test, e.other].some((x) => x != null && Math.abs(x) >= 100);
  return big ? 0 : e.unit === 'kg' ? 2 : 1;
};

export function alsoText(e: Effect): string {
  const g = e.hist?.gap ?? e.gap;
  return `${e.label.replace(/ (that day|that night|next morning|next day)$/, '')} ${signed(g, effDp(e))}`;
}

export function EffectsTable({ t, model }: { t: TestDef; model: Model }) {
  const today = todayIso();
  const rows = useMemo(() => otherEffects(t, model.testByDate, today, model.settings.raw), [t, model, today]);
  if (!rows.length) return null;
  const near = rows.find((e) => e.main)?.near ?? rows[0].near;
  const next = rows.find((e) => !e.main && e.verdict && e.hist);
  const nextHref = next && t.testRule !== 'on_dates' && !t.testSource.startsWith('days:')
    ? `#/tests/new?${new URLSearchParams({ name: t.name, source: t.testSource, rule: t.testRule, value: t.testValue, outcome: next.id }).toString()}`
    : null;
  return (
    <>
      <div class="card">
        <h2>What else changes on those days</h2>
        <div class="table-wrap"><table class="data effects">
          <thead><tr><th>Measure</th><th class="num">This test</th><th class="num">All your history</th><th>Read</th></tr></thead>
          <tbody>{rows.map((e) => (
            <tr key={e.id} class={e.main ? 'main' : ''}>
              <td><a href={helpsHref(e.id)}>{e.label} ›</a>{e.main && <span class="main-tag">main</span>}</td>
              <td class="num">{e.gap != null ? signed(e.gap, effDp(e)) : '–'}</td>
              <td class="num">{e.hist ? <>{signed(e.hist.gap, effDp(e))}<div class="small muted">{Math.min(99, Math.round(e.hist.sure * 100))}% sure</div></> : '–'}</td>
              <td class={`read ${e.verdict ?? ''}`}>{READ_WORD(e)}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <div class="small muted">
          Gaps are days with it minus days without, on every measure the app has. <b>This test</b>: the test's own dates{near ? ', plus days without it from just before it started and just after it ended, because the test had too few' : ''} (the same days as the main answer). <b>All your history</b>: every earlier period with and without it, pooled with this test the same way as the main answer, with how sure the app is of the direction. Read goes by the history column when there is one: Leaning from 80% sure, Better or Worse from 95%. With this many measures one or two leanings will be chance, so treat them as leads. Tap a measure to see everything that changes it.
        </div>
      </div>
      {nextHref && next && (
        <div class="card stack" style={{ gap: '8px' }}>
          <h2 style={{ margin: 0 }}>Make one the main question</h2>
          <div class="small">{next.label} looks worth a proper look. Start a round with it as the main outcome, using the same days.</div>
          <a class="btn" style={{ alignSelf: 'flex-start' }} href={nextHref}>Test it on {lcFirstV(next.label)}</a>
        </div>
      )}
    </>
  );
}

// ---------- charts from the mockups ----------

const EVENT_TONES = ['var(--accent)', 'var(--goal)', 'var(--good)', 'var(--s4, #7a5cc4)', 'var(--bad)', 'var(--muted)'];

/** One line per event: the value each morning after, relative to the event morning. */
export function EventLines({ t, model }: { t: TestDef; model: Model }) {
  const r = evaluateEvent(t, model.testByDate, todayIso());
  const key = t.outcome === 'ketosis_back' ? 'ketosis' : 'weight';
  const evs = r.events.slice(0, 6).map((e) => {
    const base = model.testByDate.get(e.date)?.f[key];
    const pts: { k: number; v: number }[] = [];
    for (let k = 0; k <= 7; k++) {
      const v = model.testByDate.get(addDays(e.date, k))?.f[key];
      if (typeof v === 'number' && (key === 'ketosis' || typeof base === 'number')) pts.push({ k, v: key === 'ketosis' ? v : v - (base as number) });
    }
    return { date: e.date, pts };
  }).filter((e) => e.pts.length > 1);
  if (!evs.length) return null;
  const W = 340, H = 150, L = 30, B = 20;
  const ys = evs.flatMap((e) => e.pts.map((p) => p.v)).concat(key === 'ketosis' ? [4] : [0]);
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const x = (k: number) => L + (k / 7) * (W - L - 8);
  const y = (v: number) => 8 + (1 - (v - lo) / span) * (H - B - 8);
  const ref = key === 'ketosis' ? 4 : 0;
  return (
    <div class="card">
      <h2>{key === 'ketosis' ? 'Ketosis after each event' : 'Weight after each event'}</h2>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${key} after each event, by days after`}>
        <line x1={L} x2={W - 8} y1={y(ref)} y2={y(ref)} stroke="var(--goal)" stroke-dasharray="5 4" />
        <text x={L - 4} y={y(hi) + 4} text-anchor="end" font-size="10" fill="var(--muted)">{key === 'ketosis' ? fmt(hi, 0) : signed(hi, 1)}</text>
        <text x={L - 4} y={y(lo) + 4} text-anchor="end" font-size="10" fill="var(--muted)">{key === 'ketosis' ? fmt(lo, 0) : signed(lo, 1)}</text>
        {Array.from({ length: 8 }, (_, k) => <text key={k} x={x(k)} y={H - 4} text-anchor="middle" font-size="10" fill="var(--muted)">{k}</text>)}
        {evs.map((e, i) => (
          <g key={e.date}>
            <polyline points={e.pts.map((p) => `${x(p.k)},${y(p.v)}`).join(' ')} fill="none" stroke={EVENT_TONES[i]} stroke-width="2" />
            {e.pts.map((p) => <circle key={p.k} cx={x(p.k)} cy={y(p.v)} r="2.5" fill={EVENT_TONES[i]} />)}
          </g>
        ))}
      </svg>
      <div class="legend">{evs.map((e, i) => <span key={e.date}><i class="dot" style={{ background: EVENT_TONES[i] }} />{shortDate(e.date)}</span>)}</div>
      <div class="small muted">{key === 'ketosis' ? 'Ketosis Level each day after the event; the dashed line is 4.' : 'kg above or below that morning, by mornings after. The dashed line is that morning.'} Latest {evs.length} events.</div>
    </div>
  );
}

/** A small line of the alert's 56 days, with a mark where the two windows meet. */
export function Spark({ t, model }: { t: TestDef; model: Model }) {
  const a = evaluateAlert(t, model.testByDate, todayIso());
  const pts = a.series.map((s, i) => ({ i, v: s.value })).filter((p): p is { i: number; v: number } => p.v != null);
  if (pts.length < 4) return null;
  const W = 120, H = 32;
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), span = hi - lo || 1;
  // A 7-point running average keeps daily noise from hiding the trend.
  const sm = pts.map((p, j) => ({ i: p.i, v: pts.slice(Math.max(0, j - 6), j + 1).reduce((s, q) => s + q.v, 0) / Math.min(j + 1, 7) }));
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" style={{ flex: 'none' }}>
      <line x1={W / 2} x2={W / 2} y1="0" y2={H} stroke="var(--grid)" />
      <polyline points={sm.map((p) => `${(p.i / 55) * W},${2 + (1 - (p.v - lo) / span) * (H - 4)}`).join(' ')} fill="none" stroke={a.state === 'rising' ? 'var(--bad)' : 'var(--accent)'} stroke-width="2" />
    </svg>
  );
}
