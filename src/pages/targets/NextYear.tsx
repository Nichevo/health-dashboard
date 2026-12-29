import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { newTargetId, plusMonths, type Target } from '../../data/targets';
import { holdFor, measureFor, reachedOn, suggestNext, targetStart, targetText, yearView, type TargetData } from '../../calc/targets';
import { dateText } from '../../calc/targets';
import { carried, leftFrom } from './Rewards';
import { ValueField } from './Editor';
import { isOwn } from '../../data/targets';

// From one year to the next: every target with how it went, to keep, change
// or drop. Holds that are still counting go on across New Year, and rewards
// that weren't earned come along.

type Choice = 'keep' | 'change' | 'drop';

export function NextYear({ x, year, onDone }: { x: TargetData; year: number; onDone: (year: number) => void }) {
  const { model, saveTargets, toast } = useApp();
  const next = year + 1;
  const rows = yearView(x, year).map((r) => r.target);
  const all = [...rows, ...x.model.targets.filter((t) => t.year === year && !rows.some((r) => r.id === t.id))].filter((t, i, a) => a.findIndex((o) => o.id === t.id) === i);
  const live = all.map((t) => x.model.targets.filter((v) => v.id === t.id).sort((a, b) => (a.saved < b.saved ? -1 : a.saved > b.saved ? 1 : a.row - b.row)).pop()!).filter((t) => !t.dropped);
  const months = new Map(yearView(x, year).map((r) => [r.id, r.months.filter((v) => v != null)]));
  const start = live.map((t) => {
    const suggest = suggestNext(x, t);
    const hold = t.kind === 'hold' ? holdFor(x, t) : null;
    const there = t.kind === 'once' && !isOwn(t.measure) ? reachedOn(x, t, targetStart(x, t), x.today) : null;
    const over = hold?.state === 'done' || !!there;
    const ms = months.get(t.id) ?? [];
    const n = (s: string) => ms.filter((v) => v.status === s).length;
    const went = hold ? (hold.state === 'done' ? `Done on ${dateText(hold.end!)}` : hold.since ? `Day ${hold.counted} of ${hold.total}. The count goes on in ${next}.` : 'Not started yet')
      : there ? `Reached on ${dateText(there)}` : ms.length ? `Met in ${n('met')} of ${ms.length} month${ms.length === 1 ? '' : 's'}${n('close') ? `, close in ${n('close')}` : ''}` : `Nothing to look back on yet`;
    const by = t.kind === 'once' ? plusMonths(t.by && t.by > `${year}-12-31` ? t.by : `${next}-06-30`, 0) : null;
    const draft: Target = { ...t, id: '', year: next, value: suggest?.value ?? t.value, days: suggest?.days ?? t.days, steps: [], done: [], by, from: hold?.since ?? null, saved: x.today, note: '', row: 0 };
    return { t, went, suggested: suggest != null && (suggest.value != null || suggest.days !== t.days), draft, choice: (over ? 'drop' : 'keep') as Choice };
  });
  const [list, setList] = useState(start);
  const [bring, setBring] = useState(true);
  const [busy, setBusy] = useState(false);
  const rewards = leftFrom(model?.rewards ?? [], next);
  const set = (i: number, c: Partial<(typeof list)[number]>) => setList(list.map((r, j) => (j === i ? { ...r, ...c } : r)));
  const kept = list.filter((r) => r.choice !== 'drop');
  const save = async () => {
    setBusy(true);
    try {
      let after = 0;
      const targets = kept.map((r) => {
        const id = newTargetId(model?.targets ?? [], after);
        after = Number(id.slice(1));
        // "Keep" takes the number as it was, "change" the one shown.
        const { row: _, ...d } = r.choice === 'keep' ? { ...r.draft, value: r.t.value, days: r.t.days } : r.draft;
        return { target: { ...d, id }, what: targetText(x, d) };
      });
      await saveTargets(targets, bring ? rewards.map((r) => carried(r, next)) : []);
      toast(`${next} is set up`);
      onDone(next);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <div class="stack" style={{ gap: '14px' }}>
      <div class="banner">{x.today <= `${year}-12-31` ? `${year} keeps running until 31 December. ` : ''}Nothing in {year} changes: this makes a new set for {next}.</div>
      <section class="card">
        <h2>What goes on in {next}?</h2>
        {list.map((r, i) => {
          const m = measureFor(x, r.t);
          return (
            <div key={r.t.id} class="tg-row" style={{ marginTop: i ? 0 : '8px' }}>
              <b>{targetText(x, r.t)}</b>
              <div class="small muted">{r.went}</div>
              <div class="chips" role="group" aria-label={`${targetText(x, r.t)} in ${next}`}>
                {(['keep', 'change', 'drop'] as const).map((c) => <button key={c} type="button" class="chip" aria-pressed={r.choice === c ? 'true' : 'false'} onClick={() => set(i, { choice: c })}>{{ keep: 'Keep', change: 'Change', drop: 'Drop' }[c]}</button>)}
              </div>
              {r.choice === 'change' && (
                <>
                  <div class="tg-form">
                    <ValueField m={m} value={r.draft.value} onChange={(value) => Number.isFinite(value) && set(i, { draft: { ...r.draft, value } })} />
                    {r.t.kind === 'days' && <label class="field">Days a week<input type="number" min="1" max="7" value={r.draft.days} onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 7) set(i, { draft: { ...r.draft, days: n } }); }} /></label>}
                  </div>
                  {r.suggested && <div class="small muted">Filled in with a number that fits your last 8 weeks.</div>}
                </>
              )}
              {r.choice !== 'drop' && r.t.kind === 'once' && <label class="field" style={{ maxWidth: '220px' }}>By<input type="date" value={r.draft.by ?? ''} onInput={(e) => set(i, { draft: { ...r.draft, by: (e.target as HTMLInputElement).value || null } })} /></label>}
            </div>
          );
        })}
      </section>
      {rewards.length > 0 && <label class="card row"><input type="checkbox" checked={bring} onChange={(e) => setBring((e.target as HTMLInputElement).checked)} /> Bring along the {rewards.length} rewards you haven't earned yet</label>}
      <div class="tg-acts">
        <button class="btn primary" type="button" disabled={busy || (!kept.length && !(bring && rewards.length))} onClick={save}>{busy ? 'Saving…' : `Set up ${next}`}</button>
        <button class="btn" type="button" disabled={busy} onClick={() => onDone(year)}>Cancel</button>
      </div>
      <div class="small muted">You can add, change and drop targets for {next} at any time after this.</div>
    </div>
  );
}
