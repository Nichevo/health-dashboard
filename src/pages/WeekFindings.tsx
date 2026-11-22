import { useState } from 'preact/hooks';
import type { Model } from '../data/store';
import type { FindingRecord } from '../data/findings';
import type { Finding } from '../calc/findings';
import { IMPORTANCE_RANK, findingImportance } from '../calc/importance';
import { amountText, sizeText } from '../calc/effect';
import { MINI_DAYS, miniChart, weekLines, type WeekGroups, type WeekLine } from '../calc/weekFindings';
import { findingHref } from './Findings';
import { shortDate } from '../ui/format';

// The findings that moved this week, on the weekly summary: one line per
// habit, grouped by what it affects, with a 14-day mini chart under each.

const PER_AREA = 2;

/** An average in the outcome's unit; weight changes keep their sign. */
const avgText = (v: number | null, unit: string, signed: boolean) => (v == null ? '–' : signed ? sizeText(v, unit) : amountText(v, unit));

function MiniChart({ model, line, today, faded }: { model: Model; line: WeekLine; today: string; faded: boolean }) {
  const c = miniChart(model.testByDate, line, today);
  const f = line.lead;
  const signed = f.outcome.startsWith('weight_change');
  const vals = c.days.map((d) => d.value).filter((v): v is number => v != null);
  const W = 280;
  const H = 44;
  const bw = W / MINI_DAYS;
  let bars = null;
  let base = H;
  if (vals.length) {
    if (signed) {
      const m = Math.max(...vals.map(Math.abs), 1e-6);
      base = H / 2;
      bars = c.days.map((d, i) => {
        if (d.value == null) return null;
        const h = Math.max(1.5, (Math.abs(d.value) / m) * (H / 2 - 2));
        return <rect key={d.date} x={i * bw + 2} y={d.value > 0 ? base - h : base} width={bw - 4} height={h} rx={1.5} class={`mini-bar m${d.mark}`} />;
      });
    } else {
      const hi = Math.max(...vals);
      const lo = Math.min(...vals);
      const floor = lo - (hi - lo || Math.abs(hi) || 1) * 0.35;
      bars = c.days.map((d, i) => {
        if (d.value == null) return null;
        const h = Math.max(2, ((d.value - floor) / (hi - floor || 1)) * (H - 2));
        return <rect key={d.date} x={i * bw + 2} y={H - h} width={bw - 4} height={h} rx={1.5} class={`mini-bar m${d.mark}`} />;
      });
    }
  }
  const pair = line.habits.length > 1;
  const name = (i: 0 | 1) => (pair ? line.habits[i].habit.name : 'with');
  if (!vals.length) return <div class="small muted">{f.outcomeLabel.replace(/ \(FatSecret\)/, '')}: {c.thin?.toLowerCase()}.</div>;
  return (
    <div class={`mini${faded ? ' faded' : ''}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${f.outcomeLabel}, last 2 weeks, days with the habit highlighted`}>
        <line x1={0} x2={W} y1={base} y2={base} class="mini-base" />
        {bars}
      </svg>
      <div class="mini-axis small muted"><span>{shortDate(c.days[0]?.date)}</span><span>{f.outcomeLabel.replace(/ \(FatSecret\)/, '')}</span><span>{shortDate(c.days[c.days.length - 1]?.date)}</span></div>
      {c.thin ? (
        <div class="small muted">{c.thin}.</div>
      ) : (
        <div class="mini-key small muted">
          <span><i class="key m1" aria-hidden="true" />{name(0)}: <b>{avgText(c.avg.with1, f.unit, signed)}</b> ({c.n.with1} {c.n.with1 === 1 ? 'day' : 'days'})</span>
          {pair && <span><i class="key m2" aria-hidden="true" />{name(1)}: <b>{avgText(c.avg.with2, f.unit, signed)}</b> ({c.n.with2})</span>}
          {c.n.without > 0 && <span><i class="key m0" aria-hidden="true" />{pair ? 'neither' : 'without'}: <b>{avgText(c.avg.without, f.unit, signed)}</b></span>}
        </div>
      )}
    </div>
  );
}

function Line({ model, line, today }: { model: Model; line: WeekLine; today: string }) {
  const faded = line.group === 'faded';
  const pair = line.habits.length > 1;
  return (
    <li class={`wf-line${faded ? ' faded' : ''}`}>
      <a href={findingHref(line.lead.key)} class="wf-name">
        {line.habits.map((h) => h.habit.name).join(' / ')}
        {line.onOff && <span class="wf-tag onoff">on and off</span>}
      </a>
      {line.habits.map((h) => (
        <div key={h.habit.name} class="wf-effects small">
          {pair && <div class="wf-sub"><i class={`key m${h.mark}`} aria-hidden="true" />{h.habit.name}</div>}
          {h.effects.map((e) => (
            <a key={e.f.key} href={findingHref(e.f.key)} class="wf-effect">
              <span>{e.what}</span>
              <span class="wf-gap">{sizeText(e.gap, e.f.unit)}</span>
              {!faded && <span class={`wf-tag ${e.helps ? 'helps' : 'worse'}`}>{e.helps ? 'helps' : 'worse'}</span>}
            </a>
          ))}
        </div>
      ))}
      {line.fadedWhy && <div class="small muted">Faded: {line.fadedWhy.charAt(0).toLowerCase() + line.fadedWhy.slice(1)}.</div>}
      <MiniChart model={model} line={line} today={today} faded={faded} />
    </li>
  );
}

function Areas({ model, groups, today, all }: { model: Model; groups: WeekGroups['confirmed']; today: string; all: boolean }) {
  return (
    <>
      {groups.map((g) => {
        const shown = all ? g.lines : g.lines.slice(0, PER_AREA);
        const more = g.lines.length - shown.length;
        return (
          <div key={g.area} class="wf-area">
            <div class="wf-area-head"><span>{g.area}</span><span>{g.lines.length}</span></div>
            <ul class="plain">{shown.map((l) => <Line key={l.id} model={model} line={l} today={today} />)}</ul>
            {more > 0 && <div class="small muted wf-more">+{more} more</div>}
          </div>
        );
      })}
    </>
  );
}

export function WeekFindings({ model, news, live, today }: { model: Model; news: FindingRecord[]; live: Finding[] | null; today: string }) {
  const [all, setAll] = useState(false);
  const [showObvious, setShowObvious] = useState(false);
  if (!news.length) return null;
  if (!live) return <div class="small muted wf-wait">{news.length} findings moved this week. Working them out…</div>;
  const rankOf = (f: Finding, rec: FindingRecord) => IMPORTANCE_RANK[findingImportance(f.key, rec.group, rec.importance, model.settings).level];
  const w = weekLines(news, live, rankOf, model.testByDate, today);
  const lines = (gs: WeekGroups['confirmed']) => gs.reduce((s, g) => s + g.lines.length, 0);
  const nConfirmed = lines(w.confirmed);
  const nFaded = lines(w.faded);
  const hidden = w.confirmed.reduce((s, g) => s + Math.max(0, g.lines.length - PER_AREA), 0);
  if (!nConfirmed && !nFaded && !w.obvious.length) return null;
  return (
    <div class="wf">
      {nConfirmed > 0 && (
        <>
          <div class="wf-head"><b>Now worth acting on</b><span class="status-pill good">{nConfirmed} this week</span></div>
          <Areas model={model} groups={w.confirmed} today={today} all={all} />
          {hidden > 0 && <button type="button" class="btn wf-all" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${nConfirmed}`}</button>}
        </>
      )}
      {nFaded > 0 && (
        <details class="wf-faded">
          <summary><span><b>Faded</b> <span class="muted">· {nFaded} no longer hold up</span></span><span aria-hidden="true" class="muted">▸</span></summary>
          <Areas model={model} groups={w.faded} today={today} all />
        </details>
      )}
      {w.obvious.length > 0 && (
        <div class="wf-obvious small muted">
          {w.obvious.length} obvious {w.obvious.length === 1 ? 'one' : 'ones'} left out (food explaining food, like calories that day).{' '}
          <button type="button" class="link" onClick={() => setShowObvious(!showObvious)}>{showObvious ? 'Hide' : 'Show'}</button>
          {showObvious && <ul class="plain">{w.obvious.map((l) => <Line key={l.id} model={model} line={l} today={today} />)}</ul>}
        </div>
      )}
    </div>
  );
}
