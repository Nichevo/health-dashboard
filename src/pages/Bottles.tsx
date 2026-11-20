import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import type { Model } from '../data/store';
import { addDays, daysBetween, formatShort, todayIso, type IsoDate } from '../data/dates';
import { fmtAmount, normUnit } from '../data/supplements';
import { bottleCost, bottleId, expiryState, forNames, money, unitWord, type Bottle, type BottleIngredient } from '../data/bottles';
import { allowDrivePhotos, canReadPhotos, driveState, onDriveState, photoStore, readPhotoText, shrinkPhoto, type PhotoSide } from '../data/bottlePhotos';
import { parseLabel } from '../calc/label';
import { aiRead, aiReadingOn, aiToFill, type AiFill } from '../data/bottleAi';
import { keyOf } from '../calc/supplements';

// My bottles: the bottles you've opened, mixed ones included, with what one
// capsule holds and roughly how many are left. New bottle: two photos (kept on
// this device), the label read into ingredients, then checked before saving.

const dayShort = (d: IsoDate) => new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Units taken from a bottle since it was opened (from the log's Bottle column). */
export function usedFrom(model: Model, b: Bottle): number {
  return model.supps.log
    .filter((t) => t.bottle && keyOf(t.bottle) === keyOf(b.name) && keyOf(t.name) === keyOf(forNames(b)[0] ?? '') && (!b.opened || t.date >= b.opened) && (!b.finished || t.date <= b.finished))
    .reduce((s, t) => s + (t.pills ?? b.usual), 0);
}

export function leftIn(model: Model, b: Bottle): { left: number; runsOut: IsoDate | null } | null {
  if (b.size == null) return null;
  const left = Math.max(0, b.size - usedFrom(model, b));
  return { left, runsOut: b.usual > 0 ? addDays(todayIso(), Math.floor(left / b.usual)) : null };
}

export function BottlesPage({ model }: { model: Model }) {
  const open = model.supps.bottles.filter((b) => !b.finished).sort((a, b) => (b.opened ?? '').localeCompare(a.opened ?? ''));
  const done = model.supps.bottles.filter((b) => b.finished).sort((a, b) => (b.finished ?? '').localeCompare(a.finished ?? ''));
  const { toast } = useApp();
  const [need, setNeed] = useState(driveState.need);
  const [waiting, setWaiting] = useState(0);
  const [round, setRound] = useState(0);
  const [asking, setAsking] = useState(false);
  const [moving, setMoving] = useState<{ done: number; of: number } | null>(null);
  useEffect(() => onDriveState(() => setNeed(driveState.need)), []);
  // Photos only on this device (taken before Drive, or offline) upload here.
  const ids = model.supps.bottles.map((b) => b.id);
  useEffect(() => {
    let live = true;
    void photoStore.sync(ids, (done, of) => { if (live) setMoving(of > 0 && done < of ? { done, of } : null); }).then((r) => {
      if (!live) return;
      setMoving(null);
      setWaiting(r.waiting);
      if (r.uploaded) toast(`${r.uploaded} photo${r.uploaded === 1 ? '' : 's'} saved to your Google Drive`);
    });
    return () => { live = false; };
  }, [ids.join('\n'), round]);
  const allow = async () => {
    setAsking(true);
    try { await allowDrivePhotos(); setRound((r) => r + 1); } catch (e) { toast(errText(e)); }
    setAsking(false);
  };
  return (
    <div class="page">
      <div>
        <a class="small" href="#/supplements">‹ My supplements</a>
        <h1>My bottles</h1>
      </div>
      {(need || waiting > 0) && (
        <div class="card stack" style={{ gap: '8px' }}>
          <b>Keep bottle photos in your Google Drive</b>
          <div class="small muted">Photos go in a private folder in your Drive, so they show on every device and browser. The app can only see the files it makes there, nothing else in your Drive.{waiting > 0 ? ` ${waiting} photo${waiting === 1 ? '' : 's'} on this device still to upload.` : ''}</div>
          <button class="btn primary" disabled={asking} onClick={allow}>{asking ? 'Opening Google…' : need ? 'Allow Google Drive' : 'Upload now'}</button>
        </div>
      )}
      {moving && <div class="banner small">Saving photos to your Google Drive: {moving.done} of {moving.of}. Keep this screen open until it's done.</div>}
      <a class="btn primary" href="#/supplements/bottles/new" style={{ textAlign: 'center' }}>New bottle</a>
      {!model.supps.bottles.length && (
        <div class="card small muted">
          No bottles yet. Add one when you open a new bottle, mixed ones especially: each capsule's ingredients are then counted as their own supplements when you tick it on Today. Bottles are optional, a supplement with no bottle keeps your usual amount.
        </div>
      )}
      {open.length > 0 && <div class="supp-slot-label">Open</div>}
      {open.map((b) => <BottleCard key={`${b.id}#${round}`} model={model} b={b} />)}
      {done.length > 0 && <div class="supp-slot-label">Finished</div>}
      {done.map((b) => <BottleCard key={`${b.id}#${round}`} model={model} b={b} />)}
      <div class="small muted">Bottles are kept in the {model.settings.tabs.suppBottles} tab of your sheet. Label photos are kept in a private "Health dashboard bottle photos" folder in your Google Drive, with a copy on this device.</div>
    </div>
  );
}

function BottleCard({ model, b }: { model: Model; b: Bottle }) {
  const { finishBottle, toast } = useApp();
  const [photo, setPhoto] = useState<{ front: string | null; label: string | null }>({ front: null, label: null });
  const [view, setView] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([photoStore.get(b.id, 'front'), photoStore.get(b.id, 'label')]).then(([front, label]) => { if (live) setPhoto({ front, label }); });
    return () => { live = false; };
  }, [b.id]);
  const left = !b.finished ? leftIn(model, b) : null;
  const exp = !b.finished ? expiryState(b.expires, todayIso()) : '';
  const cost = bottleCost(b);
  const low = left && left.left <= b.usual * 7;
  const addPhoto = async (side: PhotoSide, file: File | undefined) => {
    if (!file) return;
    try {
      const url = await shrinkPhoto(file);
      await photoStore.put(b.id, side, url);
      setPhoto((p) => ({ ...p, [side]: url }));
    } catch (e) { toast(errText(e)); }
  };
  const finish = async (date: IsoDate | null) => {
    setBusy(true);
    try { await finishBottle(b, date); toast(date ? `${b.name}: finished` : `${b.name}: open again`); } catch (e) { toast(errText(e)); }
    setBusy(false);
  };
  return (
    <div class="card stack">
      <div class="bottle-head">
        {photo.front || photo.label
          ? <button class="bottle-thumb" aria-label={`Show the ${b.name} label photo`} onClick={() => setView(photo.label ?? photo.front)}><img src={photo.front ?? photo.label ?? ''} alt="" /></button>
          : <label class="bottle-thumb empty"><span class="small">Add photo</span><input type="file" accept="image/*" capture="environment" class="sr-only" onChange={(e) => void addPhoto('label', (e.target as HTMLInputElement).files?.[0])} /></label>}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{b.name}{low && <span class="status-pill bad" style={{ marginLeft: '6px' }}>Running low</span>}{exp === 'expired' && <span class="status-pill bad" style={{ marginLeft: '6px' }}>Expired</span>}{exp === 'soon' && <span class="status-pill bad" style={{ marginLeft: '6px' }}>Expires soon</span>}{!b.ings.length && <span class="status-pill" style={{ marginLeft: '6px' }}>Needs details</span>}</div>
          <div class="small muted">
            For {forNames(b).join(', ')} · {unitWord(b.usual, b.per)} usually
            {b.opened ? ` · opened ${formatShort(b.opened)}` : ''}
            {b.finished ? ` · finished ${formatShort(b.finished)}${b.opened ? `, ${daysBetween(b.opened, b.finished) + 1} days` : ''}` : ''}
          </div>
        </div>
      </div>
      {left && (
        <div>
          <div class="between small" style={{ marginBottom: '4px' }}>
            <span><b>About {Math.round(left.left)} of {b.size}</b> left</span>
            {left.runsOut && <span class="muted">Runs out about {dayShort(left.runsOut)}</span>}
          </div>
          <div class="supp-bar" role="img" aria-label={`About ${Math.round(left.left)} of ${b.size} left`}><div style={{ width: `${(left.left / (b.size || 1)) * 100}%` }} /></div>
        </div>
      )}
      <div class="chips">
        {b.ings.map((g) => <span key={g.ingredient} class="status-pill">{g.countsAs} {fmtAmount(g.amount, g.unit)}</span>)}
      </div>
      <div class="small muted">Per {b.per}.{b.expires ? ` Expires ${formatShort(b.expires)}.` : ''}{photo.front || photo.label ? ` ${photoStore.where}.` : ''}</div>
      {cost && <div class="small">{money(b.cost!)} a bottle · {money(cost.perUnit)} a {b.per} · about {money(cost.perMonth)} a month at {unitWord(b.usual, b.per)} a day</div>}
      {b.link && /^https:\/\//.test(b.link) && <a class="small" href={b.link} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>Product page ›</a>}
      {(photo.front || photo.label) && (
        <div class="row" style={{ gap: '8px' }}>
          {photo.front && <button class="btn small-btn" onClick={() => setView(photo.front)}>Front photo</button>}
          {photo.label && <button class="btn small-btn" onClick={() => setView(photo.label)}>Label photo</button>}
        </div>
      )}
      <div class="row" style={{ gap: '8px' }}>
        <a class={`btn${b.ings.length ? '' : ' primary'}`} href={`#/supplements/bottles/edit/${encodeURIComponent(b.id)}`} style={{ flex: 1, textAlign: 'center' }}>{b.ings.length ? 'Edit' : 'Add the details'}</a>
        <button class="btn" disabled={busy} onClick={() => finish(b.finished ? null : todayIso())} style={{ flex: 1 }}>{b.finished ? 'Open again' : 'Finished'}</button>
      </div>
      {view && (
        <div class="supp-sheet" role="dialog" aria-modal="true" aria-label={`${b.name} photo`} onClick={() => setView(null)}>
          <div class="supp-sheet-body stack">
            <img src={view} alt={`${b.name} label`} style={{ width: '100%', borderRadius: '12px' }} />
            <button class="btn" onClick={() => setView(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- new bottle ----------

type Row = BottleIngredient & { part?: boolean; amountText: string };
const PER = ['capsule', 'tablet', 'softgel', 'scoop', 'serve', 'gummy', 'sachet'];
const UNITS = ['mg', 'g', 'mcg', 'IU', 'billion CFU'];

export function NewBottlePage({ model, forName, edit }: { model: Model; forName?: string; edit?: Bottle }) {
  const { saveBottle, toast } = useApp();
  const known = model.supps.items.map((i) => i.name);
  const [front, setFront] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!edit) return;
    let live = true;
    void Promise.all([photoStore.get(edit.id, 'front'), photoStore.get(edit.id, 'label')]).then(([f, l]) => { if (live) { setFront(f); setLabel(l); } });
    return () => { live = false; };
  }, [edit?.id]);
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [reading, setReading] = useState(false);
  const [name, setName] = useState(edit?.name ?? '');
  const [per, setPer] = useState(edit?.per ?? 'capsule');
  const [size, setSize] = useState(edit?.size != null ? String(edit.size) : '');
  const [usual, setUsual] = useState(edit?.usual ?? 1);
  // Supplements on your plan (or that you take) are ticked to count on Today; the rest are just logged.
  const onPlan = new Set(model.supps.items.filter((i) => i.plan || i.status === 'taking').map((i) => i.key));
  const [forSel, setForSel] = useState<string[]>(edit?.ings.length ? forNames(edit) : forName ? [forName] : []);
  // A plan supplement named in the product name (say "Electrolytes") is the combined one this bottle is for.
  const stem = (s: string) => keyOf(s).replace(/s\b/g, '');
  // Every supplement you track (plan, Tracking columns like Electrolytes, your list), not ones that only come from a bottle.
  const planNames = model.supps.items.filter((i) => !i.viaBottle).map((i) => i.name);
  const namedIn = (product: string) => planNames.filter((n) => stem(n).length > 2 && stem(product).includes(stem(n)));
  /** Pre-ticks what a reading found: ingredients on your plan, plus a combined plan supplement named in the product name. Nothing else. */
  const addFor = (names: string[], product = name) => {
    const add = [...namedIn(product), ...names.filter((n) => onPlan.has(keyOf(n)))];
    setForSel((s) => [...s, ...add.filter((n) => !s.some((x) => keyOf(x) === keyOf(n)))]);
  };
  const toggleFor = (n: string) => setForSel((s) => (s.some((x) => keyOf(x) === keyOf(n)) ? s.filter((x) => keyOf(x) !== keyOf(n)) : [...s, n]));
  const [opened, setOpened] = useState<IsoDate>(edit?.opened ?? todayIso());
  const [expires, setExpires] = useState<string>(edit?.expires ?? '');
  const [costText, setCostText] = useState(edit?.cost != null ? String(edit.cost) : '');
  const [link, setLink] = useState(edit?.link ?? '');
  const [rows, setRows] = useState<Row[]>(() => (edit?.ings ?? []).map((g) => ({ ...g, amountText: String(g.amount) })));
  const [busy, setBusy] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [aiBusy, setAiBusy] = useState<'photo' | 'page' | null>(null);
  const [aiDone, setAiDone] = useState<{ from: string; unsure: string[] } | null>(null);
  useEffect(() => { let live = true; void aiReadingOn().then((on) => { if (live) setAiOn(on); }); return () => { live = false; }; }, []);

  /** Puts an AI reading into the form. Ingredients are replaced; other fields are only filled when empty. */
  const applyAi = (f: AiFill, from: string) => {
    if (f.name && !name.trim()) setName(f.name);
    if (f.ings.length) {
      setRows(f.ings.map((g) => ({ ...g, amountText: String(g.amount) })));
      setPer(f.per);
      addFor(f.ings.filter((g) => !g.part).map((g) => g.countsAs), name.trim() || f.name);
    }
    if (f.size && !size) setSize(String(f.size));
    if (f.expires && !expires) setExpires(f.expires);
    if (f.cost && !costText) setCostText(String(f.cost));
    setAiDone({ from, unsure: f.unsure });
  };

  const aiPhoto = async () => {
    if (!label && !front) return;
    setAiBusy('photo');
    try { applyAi(aiToFill(await aiRead({ image: label ?? undefined, front: front ?? undefined }), known), 'your photos'); }
    catch (e) { toast(errText(e)); }
    setAiBusy(null);
  };

  const aiPage = async () => {
    const u = link.trim();
    if (!/^https:\/\//.test(u)) { toast('Paste the full product page link, starting https://'); return; }
    setAiBusy('page');
    try { applyAi(aiToFill(await aiRead({ url: u }), known), 'the product page'); }
    catch (e) { toast(errText(e)); }
    setAiBusy(null);
  };

  const snap = async (side: PhotoSide, file: File | undefined) => {
    if (!file) return;
    try {
      const url = await shrinkPhoto(file);
      if (side === 'front') setFront(url); else setLabel(url);
    } catch (e) { toast(errText(e)); }
  };

  const fill = (t: string) => {
    const r = parseLabel(t, known);
    if (!r.ings.length) { toast('No amounts found in that text. Check it, or add the ingredients below.'); return; }
    setRows(r.ings.map((g) => ({ ...g, amountText: String(g.amount) })));
    if (r.size && !size) setSize(String(r.size));
    if (r.expires && !expires) setExpires(r.expires);
    if (r.per) setPer(r.per);
    addFor(r.ings.filter((g) => !g.part).map((g) => g.countsAs), name.trim() || r.name);
  };

  const read = async () => {
    if (!label) { setShowText(true); return; }
    setReading(true);
    try {
      const t = await readPhotoText(label);
      if (t) { setText(t); fill(t); setShowText(true); } else setShowText(true);
    } catch (e) { toast(`Couldn't read the photo here (${errText(e)}). Paste or type the label instead.`); setShowText(true); }
    setReading(false);
  };

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const counted = rows.filter((r) => !r.part && r.ingredient.trim() && Number(r.amountText) > 0);
  const forOptions = [...namedIn(name), ...counted.map((r) => r.countsAs.trim()).filter(Boolean), ...forSel].filter((n, i, a) => a.findIndex((x) => keyOf(x) === keyOf(n)) === i);
  const otherPlan = planNames.filter((n) => !forOptions.some((x) => keyOf(x) === keyOf(n)));
  const ingKeys = new Set(counted.map((r) => keyOf(r.countsAs)));
  const forChosen = forOptions.filter((n) => forSel.some((x) => keyOf(x) === keyOf(n)));
  const complete = !!name.trim() && counted.length > 0 && forChosen.length > 0;
  const canSave = !!name.trim();

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    try {
      const b = {
        name: name.trim(), per, usual, size: Number(size) || null, opened, finished: edit?.finished ?? null, forName: forChosen.join('; ') || counted[0]?.countsAs.trim() || name.trim(),
        expires: (expires || null) as IsoDate | null, cost: Number(costText.replace(/[$,\s]/g, '')) || null, link: /^https:\/\//.test(link.trim()) ? link.trim() : '',
        ings: counted.map((r) => ({ ingredient: r.ingredient.trim(), amount: Number(r.amountText), unit: normUnit(r.unit) || 'mg', countsAs: r.countsAs.trim() || r.ingredient.trim() })),
      };
      const id = bottleId(b.name, b.opened);
      if (front) await photoStore.put(id, 'front', front);
      if (label) await photoStore.put(id, 'label', label);
      if (edit && edit.id !== id) await photoStore.remove(edit.id);
      await saveBottle(b, edit);
      toast(complete ? `${b.name} saved` : `${b.name} saved. Add the details any time from My bottles.`);
      location.hash = '#/supplements/bottles';
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  };

  return (
    <div class="page">
      <div>
        <a class="small" href="#/supplements/bottles">‹ My bottles</a>
        <h1>{edit ? `Edit ${edit.name}` : "New bottle"}</h1>
      </div>

      <div class="card stack">
        <h2 style={{ margin: 0, fontSize: '16px' }}>1. Photos</h2>
        <div class="small muted">The front, and the ingredients panel. {photoStore.where}: they're not put in your sheet.</div>
        <div class="bottle-shots">
          <PhotoSlot title="Front" url={front} onPick={(f) => snap('front', f)} />
          <PhotoSlot title="Ingredients" url={label} onPick={(f) => snap('label', f)} />
        </div>
        {aiOn && <>
          <button class="btn primary" disabled={(!label && !front) || !!aiBusy} onClick={aiPhoto}>{aiBusy === 'photo' ? 'Reading…' : 'Fill in with AI'}</button>
          <div class="small muted">{label || front ? 'Sends only these photos to the AI, through your own Cloudflare helper. Nothing about you, and they aren’t kept there.' : 'Add a photo of the ingredients panel first.'}</div>
          <label class="small field">Or paste the shop's page for this product
            <input type="url" value={link} onInput={(e) => setLink((e.target as HTMLInputElement).value)} placeholder="https://" />
          </label>
          <button class="btn" disabled={!/^https:\/\//.test(link.trim()) || !!aiBusy} onClick={aiPage}>{aiBusy === 'page' ? 'Reading the page…' : 'Fill in from the page'}</button>
        </>}
        <button class={`btn${aiOn ? '' : ' primary'}`} disabled={reading} onClick={read}>{reading ? 'Reading…' : aiOn ? 'Type or paste the label instead' : label && canReadPhotos() ? 'Read the label' : 'Enter the label'}</button>
      </div>

      {aiDone && (
        <div class="card stack" style={{ gap: '8px' }}>
          <div class="small" style={{ background: 'var(--good-soft)', borderRadius: '10px', padding: '8px 10px' }}>Filled in from {aiDone.from}. Check it below, then save.</div>
          {aiDone.unsure.map((u, i) => <div key={i} class="small" style={{ background: 'var(--warn-bg)', borderRadius: '10px', padding: '8px 10px' }}>{u}</div>)}
        </div>
      )}

      {showText && (
        <div class="card stack">
          <h2 style={{ margin: 0, fontSize: '16px' }}>2. Label text</h2>
          {!canReadPhotos() && <div class="small muted">This browser can't read photos by itself yet. Quickest way: open the photo in Google Photos, tap Lens, Copy text, and paste it here. Or type the ingredients.</div>}
          <textarea rows={7} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} placeholder={'Total elemental zinc: 20 mg\nGlycine 200 mg\n…'} style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '14px' }} aria-label="Label text" />
          <button class="btn" disabled={!text.trim()} onClick={() => fill(text)}>Fill in the ingredients</button>
          {label && <img src={label} alt="Ingredients photo" style={{ width: '100%', borderRadius: '12px' }} />}
        </div>
      )}

      <div class="card stack">
        <h2 style={{ margin: 0, fontSize: '16px' }}>{showText ? '3' : '2'}. Check and save</h2>
        <label class="small field">Product
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} placeholder="Brand and product name" />
        </label>
        <div class="row" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <label class="small field">Amounts are per
            <select value={per} onChange={(e) => setPer((e.target as HTMLSelectElement).value)}>{PER.map((p) => <option key={p} value={p}>{p}</option>)}</select>
          </label>
          <label class="small field">Bottle size
            <input inputMode="numeric" value={size} onInput={(e) => setSize((e.target as HTMLInputElement).value)} placeholder="60" style={{ width: '80px' }} />
          </label>
          <label class="small field">Opened
            <input type="date" value={opened} onInput={(e) => setOpened((e.target as HTMLInputElement).value as IsoDate)} />
          </label>
          <label class="small field">Expires
            <input type="date" value={expires} onInput={(e) => setExpires((e.target as HTMLInputElement).value)} />
          </label>
          <label class="small field">Cost
            <input inputMode="decimal" value={costText} onInput={(e) => setCostText((e.target as HTMLInputElement).value)} placeholder="$" style={{ width: '90px' }} />
          </label>
        </div>
        {!aiOn && <label class="small field">Product page (optional)
          <input type="url" value={link} onInput={(e) => setLink((e.target as HTMLInputElement).value)} placeholder="https://" />
        </label>}
        {(() => { const c = bottleCost({ cost: Number(costText.replace(/[$,\s]/g, '')) || null, size: Number(size) || null, usual }); return c ? <div class="small muted">{money(c.perUnit)} a {per}, about {money(c.perMonth)} a month at {unitWord(usual, per)} a day.</div> : null; })()}

        <div class="supp-slot-label">Per {per}, and what each counts as</div>
        {!rows.length && <div class="small muted">Read or enter the label above, or add the ingredients yourself.</div>}
        {rows.map((r, i) => (
          <div key={i} class={`bottle-ing${r.part ? ' part' : ''}`}>
            <input aria-label="Ingredient" value={r.ingredient} onInput={(e) => setRow(i, { ingredient: (e.target as HTMLInputElement).value })} />
            <input aria-label="Amount" inputMode="decimal" value={r.amountText} onInput={(e) => setRow(i, { amountText: (e.target as HTMLInputElement).value })} style={{ width: '70px' }} />
            <select aria-label="Unit" value={r.unit} onChange={(e) => setRow(i, { unit: (e.target as HTMLSelectElement).value })}>{[...new Set([...UNITS, r.unit])].map((u) => <option key={u} value={u}>{u}</option>)}</select>
            <label class="small" style={{ gridColumn: '1 / -1' }}>{r.part ? 'Part of a total above, not counted twice. ' : 'Counts as '}
              {!r.part && <input list="supp-names" aria-label="Counts as" value={r.countsAs} onInput={(e) => setRow(i, { countsAs: (e.target as HTMLInputElement).value })} style={{ width: '150px' }} />}
              <button class="btn small-btn" style={{ marginLeft: '6px' }} onClick={() => setRow(i, { part: !r.part })}>{r.part ? 'Count it' : 'Don’t count'}</button>
              <button class="btn small-btn" style={{ marginLeft: '6px' }} aria-label={`Remove ${r.ingredient}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button>
            </label>
          </div>
        ))}
        <datalist id="supp-names">{known.map((n) => <option key={n} value={n} />)}</datalist>
        <button class="btn small-btn" onClick={() => setRows((rs) => [...rs, { ingredient: '', amount: 0, amountText: '', unit: 'mg', countsAs: '' }])}>+ Add an ingredient</button>

        <div class="small field">
          <span>Counts on Today for</span>
          {!forOptions.length && <span class="muted">Add the ingredients first, or pick a supplement below.</span>}
          {forOptions.map((n) => (
            <label key={n} class="bottle-for">
              <input type="checkbox" checked={forChosen.includes(n)} onChange={() => toggleFor(n)} />
              <span>{n}{!ingKeys.has(keyOf(n)) ? <span class="muted"> · the whole {per}</span> : !onPlan.has(keyOf(n)) && <span class="muted"> · not on your plan</span>}</span>
            </label>
          ))}
          {otherPlan.length > 0 && (
            <select aria-label="Add a supplement from your plan" value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) toggleFor(v); }}>
              <option value="">+ Counts as another supplement you track…</option>
              {otherPlan.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
          {counted.length > 0 && !forChosen.length && <span class="muted">Tick what this counts as on Today. If your plan treats the mix as one supplement (like electrolytes), pick that one.</span>}
          {forChosen.length > 1 && <span class="muted">One tap on Today ticks all {forChosen.length}, each with its own amount and its own x in Tracking.</span>}
          {forOptions.length > forChosen.length && forChosen.length > 0 && <span class="muted">Unticked ones are still logged with their amounts, without their own x in Tracking.</span>}
        </div>
        <div class="between">
          <span class="small"><b>Usual take</b><br /><span class="muted">How many {per}s at once</span></span>
          <div class="row" style={{ gap: '6px' }}>
            <button class="btn" aria-label={`Fewer ${per}s`} onClick={() => setUsual(Math.max(1, usual - 1))}>−</button>
            <b style={{ minWidth: '90px', textAlign: 'center' }}>{unitWord(usual, per)}</b>
            <button class="btn" aria-label={`More ${per}s`} onClick={() => setUsual(usual + 1)}>+</button>
          </div>
        </div>
        {counted.length > 0 && (
          <div class="banner small">
            {unitWord(usual, per)} counts as {counted.map((r) => `${r.countsAs || r.ingredient} ${fmtAmount(Math.round(Number(r.amountText) * usual * 1000) / 1000, normUnit(r.unit) || 'mg')}`).join(', ')}.
          </div>
        )}
        <button class="btn primary" disabled={!canSave || busy} onClick={save}>{busy ? 'Saving…' : complete ? 'Save bottle' : 'Save, finish later'}</button>
        {!canSave && <div class="small muted">Give it a name to save it. Everything else can be added later from My bottles.</div>}
        {canSave && !complete && <div class="small muted">It won't be used on Today until it has at least one ingredient and at least one supplement it counts for.</div>}
      </div>
    </div>
  );
}

function PhotoSlot({ title, url, onPick }: { title: string; url: string | null; onPick: (f: File | undefined) => void }) {
  return (
    <label class={`bottle-shot${url ? ' has' : ''}`}>
      {url ? <img src={url} alt={`${title} photo`} /> : <span>{title}</span>}
      <span class="small">{url ? 'Retake' : 'Take photo'}</span>
      <input type="file" accept="image/*" capture="environment" class="sr-only" onChange={(e) => onPick((e.target as HTMLInputElement).files?.[0])} />
    </label>
  );
}
