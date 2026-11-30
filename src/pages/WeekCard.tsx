import { findingNews, useFindings } from './useFindings';
import { SundayReview } from './Goals';
import { WeekFindings } from './WeekFindings';
import { findingHref } from './Findings';
import { pct, sizeText } from '../calc/effect';
import { addDays, todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { headline, summaryWeek, weekSummary, type WeekLine } from '../calc/week';
import { activityTargets } from '../calc/exerciseModel';
import { answerFor } from '../calc/answers';
import { sourceLabel } from './testViews';
import { fmt, shortDate, signed } from '../ui/format';
import { clockAfterNoon, weekRegularity } from '../calc/timing';

// The weekly summary on Today: open on Sunday and Monday, folded away the rest of the week.

function value(l: WeekLine) {
  if (l.of != null) return `${fmt(l.value, 0)} of ${l.of}`;
  return fmt(l.value, l.dp, l.unit);
}

function change(l: WeekLine) {
  if (l.value == null || l.prev == null) return 'no week before to compare';
  const d = l.value - l.prev;
  const r = Math.round(d * 10 ** l.dp) / 10 ** l.dp;
  if (r === 0) return 'same as the week before';
  return `${signed(d, l.dp)}${l.of != null ? '' : ` ${l.unit}`} on the week before`.replace('  ', ' ');
}

const cls = (l: WeekLine) => {
  if (l.better == null || l.value == null || l.prev == null) return '';
  const d = Math.round((l.value - l.prev) * 10 ** l.dp) / 10 ** l.dp;
  if (!d) return '';
  return (d > 0) === (l.better === 'higher') ? 'good' : 'warn-ink';
};

export function WeekCard({ model }: { model: Model }) {
  const today = todayIso();
  const week = summaryWeek(today);
  const w = weekSummary(model.days, model.byDate, week, today, { ...model.settings, ...activityTargets(model.exercise, model.settings) }, model.lifeEvents);
  const reg = weekRegularity(model.nights, week.to, today);
  if (reg.value != null) {
    const at = w.lines.findIndex((l) => l.key === 'sleep');
    w.lines.splice(at >= 0 ? at + 1 : w.lines.length, 0, { key: 'regular', label: 'Sleep timing, night to night', value: Math.round(reg.value), prev: reg.prev == null ? null : Math.round(reg.prev), unit: 'min', dp: 0, better: 'lower', sub: reg.mid != null ? `middle of the night ${clockAfterNoon(reg.mid)}` : undefined });
  }
  const news = findingNews(model, today);
  // One finding worth acting on, a different one each week.
  const result = useFindings();
  const archived = new Set(model.findings.filter((r) => r.archivedOn).map((r) => r.key));
  const worth = (result?.findings ?? []).filter((f) => f.group === 'confirmed' && f.helps && !archived.has(f.key));
  const pick = worth.length ? worth[Math.floor(Date.parse(week.from) / (7 * 86_400_000)) % worth.length] : null;
  const open = today === week.to || today === addDays(week.to, 1);
  const tests = model.tests
    .filter((t) => (t.kind === 'compare' || t.kind === 'event' || t.kind === 'alert') && !/done|off/i.test(t.status) && (t.kind === 'alert' || (t.start && t.start <= week.to && (!t.end || t.end >= week.from))))
    .map((t) => ({ t, a: answerFor(t, model.tests, model.testByDate, sourceLabel, today) }))
    .filter(({ t, a }) => t.kind !== 'alert' || a.tone === 'watch')
    .slice(0, 4);
  const body = (
    <>
      <div class="week-top">
        <div class="week-kicker">{today <= week.to ? 'Your week so far' : 'Your week'} · {shortDate(week.from)} – {shortDate(week.to)}</div>
        <div class="week-head">{headline(w)}</div>
        {w.events.length > 0 && <div class="small">Also this week: {w.events.map((e) => `${e.kind.toLowerCase()}${e.note ? ` (${e.note})` : ''}`).join(', ')}.</div>}
      </div>
      <WeekFindings model={model} news={news} live={result?.findings ?? null} today={today} />
      <ul class="plain week-lines">
        {w.lines.map((l) => (
          <li key={l.key}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>{l.label}</div>
              <div class="small muted">{l.sub ? `${l.sub} · ` : ''}{change(l)}</div>
            </div>
            <b class={cls(l)}>{value(l)}</b>
          </li>
        ))}
      </ul>
      {tests.length > 0 && (
        <>
          <div class="section-label" style={{ marginTop: '12px' }}>Tests</div>
          <ul class="plain week-lines">
            {tests.map(({ t, a }) => <li key={t.id}><a href={`#/tests/${t.id}`} style={{ flex: 1 }}>{t.name}</a><span class="small muted" style={{ textAlign: 'right' }}>{a.short.replace(/<\/?b>/g, '')}</span></li>)}
          </ul>
        </>
      )}
      {pick && (
        <div class="banner" style={{ marginTop: '12px' }}><b>Worth acting on:</b> <a href={findingHref(pick.key)}>{pick.habit.name}</a>, {sizeText(pick.gap, pick.unit)} {pick.outcomeLabel.charAt(0).toLowerCase() + pick.outcomeLabel.slice(1)} ({pct(pick.pNotice)} sure it's enough to notice).</div>
      )}
      {w.focus && (
        <div class="banner" style={{ marginTop: '12px' }}><b>One thing for next week:</b> {w.focus.text}</div>
      )}
      {open && <SundayReview model={model} />}
    </>
  );
  return open ? (
    <div class="card week">{body}</div>
  ) : (
    <details class="card week">
      <summary><b>Last week</b> <span class="muted small">· {headline(w)}</span></summary>
      {body}
    </details>
  );
}
