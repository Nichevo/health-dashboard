import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { evaluateAlert, type AlertResult } from '../calc/testKinds';
import type { TestDef } from '../data/tests';
import { Spark } from './testViews';

// Early warnings were "alert" tests. They aren't experiments, so they live
// here: a card on Today and a line at the top of the matching Trends page.
// Each is still a row in the Tests tab, so they're edited in the sheet.

/** Which Trends page each warning's measure belongs to. */
const TOPIC: Record<string, string> = {
  'field:weight': 'weight',
  'field:oura.sleepScore': 'sleep',
  'field:oura.lowestHr': 'heart',
  'field:fast.hours': 'fasting',
  'field:food.netCarbs': 'food',
  'field:food.containerKcal': 'portions',
};

export const isWarning = (t: TestDef) => t.kind === 'alert';
const live = (t: TestDef) => isWarning(t) && !/done|off/i.test(t.status);

export function warningTopic(t: TestDef) {
  return TOPIC[t.testSource] ?? null;
}

const STATE_LABEL: Record<AlertResult['state'], string> = { rising: 'Rising', maybe: 'Maybe', quiet: 'Quiet', no_data: 'No data' };

/** " · 96% sure it's real" for a move past the limit. */
export function sureText(a: AlertResult) {
  if (a.state !== 'rising' && a.state !== 'maybe') return '';
  return a.sure != null ? ` · ${Math.min(99, Math.round(a.sure * 100))}% sure it's more than the usual swings` : '';
}

export function changeLabel(a: AlertResult) {
  if (a.change == null) return '–';
  const sign = a.change > 0 ? '+' : a.change < 0 ? '−' : '±';
  return a.pct ? `${sign}${Math.abs(a.change).toFixed(0)}%` : `${sign}${Math.abs(a.change).toFixed(1)}`;
}

export function WarningRow({ t, a }: { t: TestDef; a: AlertResult }) {
  const { model } = useApp();
  const topic = warningTopic(t);
  return (
    <a class="between warn-row" href={topic ? `#/trends/${topic}` : `#/tests/${t.id}`} style={{ color: 'inherit', gap: '10px' }}>
      <span style={{ minWidth: 0 }}>
        <b>{t.name}</b>
        <span class="small muted" style={{ display: 'block' }}>{a.state === 'no_data' ? 'Not enough readings' : `${changeLabel(a)} on the 28 days before (limit ${a.limit})${sureText(a)}`}</span>
      </span>
      {model && <Spark t={t} model={model} />}
      <span class={`status-pill ${a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : a.state === 'quiet' ? 'good' : ''}`}>{STATE_LABEL[a.state]}</span>
    </a>
  );
}

/** Every early warning, rising ones first. */
export function WarningsCard() {
  const { model } = useApp();
  if (!model) return null;
  const today = todayIso();
  const rows = model.tests.filter(live).map((t) => ({ t, a: evaluateAlert(t, model.testByDate, today) }));
  if (!rows.length) return null;
  const order = { rising: 0, maybe: 1, quiet: 2, no_data: 3 };
  rows.sort((x, y) => order[x.a.state] - order[y.a.state]);
  return (
    <div class="card stack" style={{ gap: '10px' }}>
      <div class="section-label">Early warnings</div>
      {rows.map(({ t, a }) => <WarningRow key={t.id} t={t} a={a} />)}
      <div class="small muted">Last 28 full days against the 28 before. Rising means moving the wrong way by the limit or more, and at least 90% sure it's more than the usual swings from week to week; Maybe means past the limit but it could still be those swings. Limits are in the Tests tab of your sheet.</div>
    </div>
  );
}

/** The warnings for one Trends page, shown above it. */
export function TopicWarnings({ topic }: { topic: string }) {
  const { model } = useApp();
  if (!model) return null;
  const today = todayIso();
  const rows = model.tests.filter((t) => live(t) && warningTopic(t) === topic).map((t) => ({ t, a: evaluateAlert(t, model.testByDate, today) }));
  if (!rows.length) return null;
  return (
    <>
      {rows.map(({ t, a }) => (
        <div key={t.id} class={a.state === 'rising' ? 'alert' : 'banner small'}>
          <b>{a.state === 'rising' ? `Early warning: ${t.name.toLowerCase()}` : a.state === 'maybe' ? `Maybe: ${t.name.toLowerCase()}` : `${t.name}: quiet`}</b>
          {' '}{a.state === 'no_data' ? 'not enough readings yet.' : `${changeLabel(a)} over the last 28 days against the 28 before (limit ${a.limit})${sureText(a)}.`}
        </div>
      ))}
    </>
  );
}
