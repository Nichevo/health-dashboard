import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { SCALE_FROM, SCALE_NEEDED, SCALE_PAIRS, pairsText, scaleDifference, scalePairs } from '../../calc/targetMeasures';
import { signed } from '../../ui/format';
import { dateText, lastLevel, type TargetData } from '../../calc/targets';

// Two scales never agree, on body fat least of all. Standing on both for a
// while gives the difference, so a new one can't make or break a target.

export function NewScale({ x }: { x: TargetData }) {
  const { model, saveSettings, toast } = useApp();
  const raw = model!.settings.raw;
  const pairs = scalePairs(raw);
  const from = raw[SCALE_FROM];
  const d = scaleDifference(raw);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({ date: x.today, oldKg: '', newKg: '', oldFat: '', newFat: '' });
  const n = [v.oldKg, v.newKg, v.oldFat, v.newFat].map(Number);
  const ok = !!v.date && n.every((k) => Number.isFinite(k) && k > 0);
  const save = async (values: Record<string, string>, said: string) => {
    setBusy(true);
    try { await saveSettings(values); toast(said); } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const field = (label: string, key: 'oldKg' | 'newKg' | 'oldFat' | 'newFat') => <label class="field">{label}<input type="number" step="any" inputMode="decimal" value={v[key]} onInput={(e) => setV({ ...v, [key]: (e.target as HTMLInputElement).value })} /></label>;
  if (!open && !from && !pairs.length) return (
    <section class="card between"><span><b>Getting a new scale?</b><br /><span class="small muted">Weigh on both for 2 weeks, so its different body fat readings don't upset your targets.</span></span><button class="btn" type="button" style={{ flex: 'none' }} onClick={() => setOpen(true)}>Set up</button></section>
  );
  return (
    <section class="card stack">
      <h2>Your new scale</h2>
      <div class="small muted">Stand on both, one straight after the other, for about 2 weeks. Log the new scale's numbers as usual from the day you switch.</div>
      <label class="field" style={{ maxWidth: '240px' }}>First day your log has the new scale's numbers<input type="date" value={from ?? ''} disabled={busy} onChange={(e) => save({ [SCALE_FROM]: (e.target as HTMLInputElement).value }, 'Saved')} /></label>
      <div class="tg-form">
        <label class="field">Morning<input type="date" max={x.today} value={v.date} onInput={(e) => setV({ ...v, date: (e.target as HTMLInputElement).value })} /></label>
        {field('Old scale, kg', 'oldKg')}{field('New scale, kg', 'newKg')}{field('Old scale, body fat %', 'oldFat')}{field('New scale, body fat %', 'newFat')}
      </div>
      <button class="btn" type="button" style={{ alignSelf: 'flex-start' }} disabled={busy || !ok} onClick={async () => { await save({ [SCALE_PAIRS]: pairsText([...pairs.filter((p) => p.date !== v.date), { date: v.date, oldKg: n[0], newKg: n[1], oldFat: n[2], newFat: n[3] }].sort((a, b) => (a.date < b.date ? -1 : 1))) }, 'Morning saved'); setV({ ...v, oldKg: '', newKg: '', oldFat: '', newFat: '' }); }}>{busy ? 'Saving…' : 'Add this morning'}</button>
      {d ? <div class="tg-check good"><b>The new scale reads {signed(d.kg, 1)} kg and {signed(d.fat, 1)} points of body fat</b><span>From {pairs.length} mornings on both. {from ? `Targets take that off from ${dateText(from)} on, so they compare like with like.` : 'Fill in the first day to use it.'} Your log keeps the numbers as the scale gave them.</span></div>
        : <div class="small muted">{pairs.length} of {SCALE_NEEDED} mornings so far. The difference counts from {SCALE_NEEDED} on.{lastLevel(x, 'bodyFat', x.today, 30) == null ? ' There is no body fat in the last month yet.' : ''}</div>}
    </section>
  );
}
