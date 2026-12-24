import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { todayIso } from '../../data/dates';
import { LAB_COLUMNS, LAB_IDEAS, type LabResult } from '../../data/labs';
import { shortDate } from '../../ui/format';
import { Card } from './common';

// Blood tests from the Labs tab. Until there are results: what to ask about.

function latestByTest(labs: LabResult[]) {
  const by = new Map<string, LabResult[]>();
  for (const r of labs) {
    const k = r.test.toLowerCase();
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return [...by.values()].map((rs) => ({ last: rs[rs.length - 1], prev: rs.length > 1 ? rs[rs.length - 2] : null, count: rs.length }));
}

const outside = (r: LabResult) => r.value != null && ((r.low != null && r.value < r.low) || (r.high != null && r.value > r.high));

function RangeBar({ r }: { r: LabResult }) {
  if (r.value == null || (r.low == null && r.high == null)) return null;
  const lo = r.low ?? 0;
  const hi = r.high ?? lo * 2;
  const span = Math.max(hi - lo, 1e-9);
  const min = lo - span * 0.5;
  const max = hi + span * 0.5;
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  return (
    <div class="labbar" aria-hidden="true">
      <span class="band" style={{ left: at(lo), width: `calc(${at(hi)} - ${at(lo)})` }} />
      <span class={`dot${outside(r) ? ' out' : ''}`} style={{ left: at(r.value) }} />
    </div>
  );
}

function AddResult() {
  const { addLabs, toast } = useApp();
  const [f, setF] = useState({ date: todayIso(), test: '', text: '', unit: '', low: '', high: '', lab: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const save = async () => {
    if (!f.test.trim() || !f.text.trim()) return toast('Add a test name and a result.');
    setBusy(true);
    try {
      const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
      await addLabs([{ date: f.date, test: f.test.trim(), text: f.text.trim(), unit: f.unit.trim(), low: num(f.low), high: num(f.high), lab: f.lab.trim(), note: '' }]);
      toast('Result saved');
      setF({ ...f, test: '', text: '', unit: '', low: '', high: '' });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Add a result" note="One row per result in the Labs tab. You can also type or paste them on the Data page.">
      <div class="grid2">
        <label class="field">Date<input type="date" value={f.date} onInput={set('date')} /></label>
        <label class="field">Test<input type="text" value={f.test} onInput={set('test')} placeholder="e.g. HbA1c" /></label>
        <label class="field">Result<input type="text" inputMode="decimal" value={f.text} onInput={set('text')} /></label>
        <label class="field">Unit<input type="text" value={f.unit} onInput={set('unit')} placeholder="e.g. mmol/mol" /></label>
        <label class="field">Range low<input type="text" inputMode="decimal" value={f.low} onInput={set('low')} /></label>
        <label class="field">Range high<input type="text" inputMode="decimal" value={f.high} onInput={set('high')} /></label>
      </div>
      <button class="btn primary block" type="button" style={{ marginTop: '10px' }} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save result'}</button>
    </Card>
  );
}

export function LabsTopic() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your data hasn't loaded yet.</div>;
  const labs = model.labs;
  const tests = latestByTest(labs);
  const lastDate = labs.length ? labs[labs.length - 1].date : null;
  return (
    <>
      {labs.length === 0 ? (
        <div class="banner"><b>No blood test results yet.</b> When you have some, add them below or in a <b>{model.settings.tabs.labs}</b> tab ({LAB_COLUMNS.join(', ')}), and they'll show here with their ranges and how they've changed.</div>
      ) : (
        <Card title="Latest results" note={`Last test ${shortDate(lastDate)}. The green band is the lab's range; orange dots are outside it.`}>
          <ul class="plain">
            {tests.map(({ last, prev, count }) => (
              <li key={last.test} class="stack" style={{ gap: '6px', padding: '10px 0', borderBottom: '1px solid var(--grid)' }}>
                <div class="between"><b>{last.test}</b><span><b>{last.text}</b> <span class="small muted">{last.unit}</span></span></div>
                <RangeBar r={last} />
                <div class="between small muted">
                  <span>{last.low != null || last.high != null ? `Range ${last.low ?? ''}${last.low != null && last.high != null ? ' to ' : last.high != null ? 'under ' : ' or more'}${last.high ?? ''}` : 'No range given'}</span>
                  <span>{prev ? `was ${prev.text} on ${shortDate(prev.date)}` : count === 1 ? `on ${shortDate(last.date)}` : ''}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <AddResult />
      <Card title="Tests worth asking about" note="Tests people on low carb and fasting often ask their doctor about. A starting point for that conversation, not advice.">
        {LAB_IDEAS.map((g) => (
          <div key={g.group} style={{ marginBottom: '8px' }}>
            <div class="section-label">{g.group}</div>
            <ul class="plain">{g.tests.map((t) => <li key={t.name} class="small" style={{ padding: '4px 0' }}><b>{t.name}</b>: {t.why}</li>)}</ul>
          </div>
        ))}
      </Card>
    </>
  );
}
