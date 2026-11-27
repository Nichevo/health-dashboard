import { useMemo } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived } from '../data/tests';
import { KIND_LABEL, prepare, whatChanges, type ChangeRow } from '../calc/findings';
import { OUTCOMES } from '../calc/testEngine';
import { thenAndNow } from '../calc/answers';
import { amountText, noticeFor, pct, sizeText } from '../calc/effect';
import { GROUP_LABEL, findingHref } from './Findings';
import { helpsHref } from './sizeViews';
import { useFindings } from './useFindings';

// What changes one measure: every finding and focused test on it, biggest
// noticeable first, as one picture. Linked from each finding, the "what else
// changes" tables, the Tests summary and the Trends pages.

const lc = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** The main measure for each Trends page, for its "What changes…" link. */
export const TOPIC_OUTCOME: Record<string, string> = {
  sleep: 'sleep_hours_night',
  heart: 'lowest_hr_night',
  weight: 'weight_change_3',
  food: 'ketosis_next',
  fasting: 'ketosis_next',
  bp: 'bp_am_sys_next',
  allergy: 'check_allergy_next',
};

/** A link card for the top of a Trends page. */
export function WhatChangesLink({ outcome }: { outcome: string }) {
  const label = OUTCOMES.find((o) => o.id === outcome)?.label ?? outcome;
  return <a class="card between" href={helpsHref(outcome)} style={{ color: 'inherit', padding: '12px 16px' }}><span><b>What changes your {lc(label.replace(/ (that night|next morning|next day|that day|to 3 mornings later)$/, ''))}</b><span class="small muted" style={{ display: 'block' }}>Every habit that helps or hurts it, from your findings and tests</span></span><span aria-hidden="true">›</span></a>;
}

function Forest({ rows, unit, notice }: { rows: ChangeRow[]; unit: string; notice: number }) {
  const W = 600, L = 170, R = 12, T = 6, rowH = 28, B = 22;
  const H = T + rows.length * rowH + B;
  let lo = Math.min(-notice * 1.5, ...rows.map((r) => r.f.lo));
  let hi = Math.max(notice * 1.5, ...rows.map((r) => r.f.hi));
  const pad = (hi - lo) * 0.05;
  lo -= pad;
  hi += pad;
  const x = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  const ticks = [lo + pad, 0, hi - pad].filter((v, i, a) => a.findIndex((w) => Math.abs(w - v) < (hi - lo) * 0.1) === i);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="forest" role="img" aria-label={`Likely change for each habit, with the too-small-to-notice band shaded`}>
      <rect x={x(-notice)} y={T} width={x(notice) - x(-notice)} height={rows.length * rowH} class="band" />
      <line x1={x(0)} x2={x(0)} y1={T} y2={T + rows.length * rowH} class="zero" />
      {rows.map((r, i) => {
        const y = T + i * rowH + rowH / 2;
        const tone = `${r.f.helps ? 'good' : 'bad'}${r.f.group === 'confirmed' ? '' : ' faint'}`;
        const name = r.f.habit.name.length > 24 ? `${r.f.habit.name.slice(0, 23)}…` : r.f.habit.name;
        return (
          <g key={r.f.key}>
            <text x={0} y={y + 4} class="lab">{name}</text>
            <line x1={x(r.f.lo)} x2={x(r.f.hi)} y1={y} y2={y} class={`rng ${tone}`} />
            <circle cx={x(r.f.gap)} cy={y} r={5} class={tone} />
          </g>
        );
      })}
      {ticks.map((v) => <text key={v} x={x(v)} y={H - 6} text-anchor="middle" class="tick">{v === 0 ? '0' : sizeText(v, unit)}</text>)}
    </svg>
  );
}

export function WhatChanges({ outcome }: { outcome: string }) {
  const { model } = useApp();
  const result = useFindings();
  const today = todayIso();
  const tau = result?.tau;
  const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw, tau) : null), [model, today, tau]);
  const back = <button class="link-btn" style={{ minHeight: '44px', textDecoration: 'none', alignSelf: 'flex-start' }} onClick={() => (history.length > 1 ? history.back() : (location.hash = '#/tests'))}>‹ Back</button>;
  const def = OUTCOMES.find((o) => o.id === outcome);
  if (!def) return <div class="page">{back}<div class="card muted">Unknown measure.</div></div>;
  if (!model || !result || !p) return <div class="page">{back}<div class="card muted">Working out findings…</div></div>;
  const archived = new Set(model.findings.filter((r) => r.archivedOn).map((r) => r.key));
  const live = result.findings.filter((f) => !archived.has(f.key));
  const rows = whatChanges(p, live, outcome);
  const unit = def.unit ?? '';
  const notice = rows[0]?.f.notice ?? noticeFor(outcome, model.settings.raw);
  const measures = OUTCOMES.filter((o) => live.some((f) => f.outcome === o.id && f.group !== 'focus' && f.group !== 'faded'));
  const tests = model.tests.filter((t) => t.kind === 'compare' && t.outcome === outcome && !isArchived(t) && t.start && t.start <= today);
  const label = lc(def.label);
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      {back}
      <h1 style={{ fontSize: '22px' }}>What changes your {label}</h1>
      {measures.length > 1 && (
        <div class="chips" role="group" aria-label="Measure">
          {measures.map((o) => <a key={o.id} class="chip" aria-current={o.id === outcome ? 'page' : undefined} aria-pressed={o.id === outcome ? 'true' : 'false'} href={helpsHref(o.id)} style={{ display: 'inline-flex', alignItems: 'center' }}>{o.label}</a>)}
        </div>
      )}
      {!rows.length && <div class="card muted">Nothing clearly changes {label} yet. Findings show up here once a habit is at least 90% sure to move it.</div>}
      {rows.length > 0 && (
        <div class="card stack">
          <div class="between"><h2 style={{ margin: 0 }}>Likely range</h2><span class="small muted">notice: {amountText(notice, unit)}</span></div>
          <Forest rows={rows} unit={unit} notice={notice} />
          <div class="small muted">Grey band: too small to notice. Solid: worth acting on. Faint: still building or real but small. Green helps, orange makes it worse.</div>
        </div>
      )}
      {rows.length > 0 && (
        <div class="card">
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Change</th><th class="num">Gain</th><th class="num">≥ {amountText(notice, unit)}</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.f.key}>
                <td style={{ whiteSpace: 'normal' }}>
                  <a href={findingHref(r.f.key)}><b>{r.f.habit.name}</b></a>
                  <div class="small muted">{KIND_LABEL[r.f.kind]}{r.same.length > 0 && <> · same days as {r.same.map((x) => lc(x.habit.name)).join(', ')}</>}</div>
                </td>
                <td class={`num ${r.f.group === 'small' ? '' : r.f.helps ? 'good' : 'bad'}`}><b>{sizeText(r.f.gap, unit)}</b></td>
                <td class="num">{pct(r.f.pNotice)}</td>
                <td>{r.f.group === 'confirmed' ? 'Worth it' : GROUP_LABEL[r.f.group]}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div class="small muted">Gain against days without it, trend-adjusted and pulled back for luck. Habits done on mostly the same days are folded into the strongest one, so one thing isn't counted twice.</div>
        </div>
      )}
      {tests.length > 0 && (
        <div class="card stack">
          <h2 style={{ margin: 0 }}>Focused tests on {label}</h2>
          {tests.map((t) => {
            const c = thenAndNow(t, model.testByDate, today, model.settings.raw)?.confidence;
            return (
              <a key={t.id} class="between" href={`#/tests/${t.id}`} style={{ color: 'inherit', gap: '10px' }}>
                <span>{t.name}</span>
                <span class="small">{c ? <><b>{sizeText(c.gap, unit)}</b> · {pct(c.pNotice)} noticeable</> : 'No read yet'}</span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
