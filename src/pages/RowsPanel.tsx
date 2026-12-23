import { useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { isBlank, type Raw } from '../data/dailyNumbers';
import { serialToIso } from '../data/dates';
import { headingKey, matchDates, matchHeadings, readRows, rowPerDay, rowsToAdd, startsWithHeadings, type Goal, type Row, type Unread } from '../data/incoming';
import { parseText } from '../data/pasted';
import { openTable, type FileSheet } from '../data/readXlsx';
import { dateColumn, read, show, type TableColumn } from '../data/tables';
import { Choice, Panel } from './DataPanels';
import { rowsOf } from './TablePanels';
import { colName, MOST_NEW, type Line, type Put, type TableNow } from './useTable';

// Rows from somewhere else into a table: pasted, or from an Excel or CSV file.
// You see which column goes where before anything is saved.

/** A block copied somewhere else and pasted in a cell here. */
export interface FromElsewhere { block: string[][]; line: Line; c: TableColumn }

/** new: rows below the last one. over: the rows from the cell you pasted in. days: each row to the day it's about. */
type Way = 'new' | 'over' | 'days';

const count = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

export interface RowsIn {
  way: Way;
  /** What to put in cells there are already. */
  puts: Put[];
  /** Rows to put in. */
  rows: Row[];
  /** For the first rows of the block: where each goes, or why it doesn't. */
  goes: (i: number) => { name: string; out: boolean };
  read: Row[];
  bad: Unread[];
  notes: string[];
  /** Cells that hold something else now, which are left alone unless you say so. */
  differ: number;
  /** What has to be chosen first. */
  needs?: string;
}

/** Works out what a block does to the table. `to` says where each of its columns goes, `at` where it was pasted, `up` that its rows go up the page from there. */
export function rowsIn(t: TableNow, lines: string[][], to: (Goal | undefined)[], from: number, ask: { over?: boolean; at?: Line; up?: boolean; replace?: boolean }): RowsIn {
  const date = t.tracking ? t.columns[0] : undefined;
  const dated = date && to.some((g) => g?.c === date);
  const way: Way = dated ? 'days' : ask.over && ask.at ? 'over' : 'new';
  const typed = (c: TableColumn, text: string) => read(c, text, t.today);
  const notes: string[] = [];
  const nothing = { way, puts: [], rows: [], goes: () => ({ name: '', out: true }), read: [], bad: [], notes, differ: 0 };
  if (!to.some(Boolean)) return { ...nothing, needs: 'Choose which column goes where.' };

  if (way === 'new') {
    if (t.tracking) return { ...nothing, needs: 'Choose which column has the date.' };
    const { rows, bad } = readRows(lines, to, typed, t.today, from);
    const by = dateColumn({ columns: t.columns });
    if (by && !to.some((g) => g?.c === by)) return { ...nothing, read: rows, needs: `Choose which column goes to ${by.label}.` };
    const add = rowsToAdd(rows, t.columns, (i) => t.lines.map((l) => t.at(l, i)), t.today);
    if (add.twins) notes.push(`${rowsOf(add.twins)} ${add.twins === 1 ? 'is' : 'are'} in the table already, so ${add.twins === 1 ? 'it stays' : 'they stay'} out.`);
    if (add.dateless.length) notes.push(`${rowsOf(add.dateless.length)} without a date ${add.dateless.length === 1 ? 'stays' : 'stay'} out.`);
    if (add.rows.length > MOST_NEW) notes.push(`The first ${MOST_NEW.toLocaleString()} go in now. Do the same once more for the rest.`);
    const go = new Set(add.rows);
    return { ...nothing, rows: add.rows.slice(0, MOST_NEW), read: rows, bad: bad.filter((x) => go.has(rows[x.line - from])), goes: (i) => ({ name: go.has(rows[i]) ? 'New' : '', out: !go.has(rows[i]) }) };
  }

  // Which row of the table each line goes to.
  let lineOf: (i: number) => Line | undefined;
  let twice = 0;
  let missing = 0;
  if (way === 'days') {
    const days = new Map(t.lines.map((l) => [l.day, l]));
    const first = readRows(lines, to.map((g) => (g?.c === date ? g : undefined)), typed, t.today, from);
    // The time beside a date tells the first weigh-in of a day from a later one.
    const { days: rowOn, twice: n } = rowPerDay(first.rows, date!);
    twice = n;
    const goes = new Map([...rowOn].map(([day, r]) => [r, days.get(serialToIso(day))]));
    missing = [...goes.values()].filter((l) => !l).length;
    const dateless = lines.filter((l, i) => !first.rows[i].cells.size && to.some((g, j) => g && l[j]?.trim())).length;
    if (dateless) notes.push(`${rowsOf(dateless)} without a date ${dateless === 1 ? 'stays' : 'stay'} out.`);
    lineOf = (i) => goes.get(first.rows[i]);
  } else {
    const start = t.shown.findIndex((l) => l.key === ask.at!.key);
    lineOf = (i) => (start < 0 ? undefined : t.shown[start + (ask.up ? -i : i)]);
  }
  if (twice) notes.push(`${count(twice, 'day')} ${twice === 1 ? 'is' : 'are'} in it more than once: the earliest one counts.`);
  if (missing) notes.push(`${count(missing, 'day')} ${missing === 1 ? 'has' : 'have'} no row in ${t.name}, so ${missing === 1 ? 'it stays' : 'they stay'} out.`);
  const got = readRows(lines, to, (c, text, i) => { const l = lineOf(i); return l && c !== date ? t.readCell(l, c, text) : typed(c, text); }, t.today, from);
  const puts: Put[] = [];
  let differ = 0;
  got.rows.forEach((r, i) => {
    const line = lineOf(i);
    if (!line) return;
    for (const [index, raw] of r.cells) {
      const c = t.columns.find((x) => x.index === index)!;
      if (c === date || t.auto(line, c)) continue;
      const now = t.at(line, index);
      if (show(c, now, t.today) === show(c, raw, t.today)) continue;
      if (way === 'days' && !isBlank(now)) { differ++; if (!ask.replace) continue; }
      puts.push({ line, c, raw });
    }
  });
  const past = way === 'over' ? lines.filter((_, i) => !lineOf(i)).length : 0;
  if (past) notes.push(`${rowsOf(past)} would go past the ${ask.up ? 'first' : 'last'} row here, so ${past === 1 ? 'it stays' : 'they stay'} out.`);
  return { ...nothing, puts, differ, read: got.rows, bad: got.bad.filter((x) => lineOf(x.line - from)), goes: (i) => { const l = lineOf(i); return { name: l ? t.nameOf(l) : '', out: !l }; } };
}

/** The first screen: choose a file, or paste. */
export function RowsPanel({ t, pasted, excel, close }: {
  t: TableNow;
  /** Pasted in a cell, so there's nothing to choose. */
  pasted?: FromElsewhere;
  /** On a phone the button that saves the table as a file is in here too. */
  excel?: ComponentChildren;
  close: () => void;
}) {
  const [block, setBlock] = useState<string[][] | undefined>(pasted?.block);
  const [sheets, setSheets] = useState<FileSheet[]>([]);
  const [sheet, setSheet] = useState(0);
  const [text, setText] = useState('');
  const [why, setWhy] = useState('');
  const use = (rows: string[][]) => {
    const full = rows.filter((r) => r.some((x) => x.trim()));
    if (full.length) setBlock(rows.slice(rows.indexOf(full[0])));
    else setWhy('There are no rows in it.');
  };
  const look = async (list: FileSheet[], i: number) => { setSheet(i); setBlock(undefined); use(await list[i].read()); };
  const open = async (file: File | undefined) => {
    if (!file) return;
    setWhy('');
    try {
      const list = await openTable(file);
      setSheets(list);
      // The one with the name of this table, else the first.
      await look(list, Math.max(0, list.findIndex((s) => s.name.trim().toLowerCase() === t.name.toLowerCase())));
    } catch (e) { setWhy(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <Panel name="Paste or upload rows">
      <div class="between"><b>{pasted ? 'Paste: is this right?' : 'Paste or upload rows'}</b><button class="btn small-btn" onClick={close}>Close</button></div>
      {block ? (
        <>
          {sheets.length > 1 && <label class="row small"><span class="muted">Sheet</span><select value={sheet} onChange={(e) => void look(sheets, Number(e.currentTarget.value))}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
          <CheckRows key={`${sheet}`} t={t} block={block} pasted={pasted} close={close} />
        </>
      ) : (
        <>
          {excel}
          <div class="small muted">{t.tracking ? 'For rows with a date in them. Each goes to its own day, and only fills what is still empty unless you say otherwise.' : 'New rows go below the last one. Those that are in the table already stay out.'} You see what goes where before anything is saved.</div>
          <div class="row wrap">
            <label class="btn small-btn primary file-pick">Choose a file<input type="file" accept=".xlsx,.csv,.tsv,.txt,text/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/octet-stream" onChange={(e) => { void open(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
            <span class="small muted">Excel (.xlsx) or CSV</span>
          </div>
          <textarea rows={3} aria-label="Rows you copied" placeholder="Or paste rows here that you copied from a spreadsheet" value={text} onInput={(e) => setText(e.currentTarget.value)} onPaste={(e) => { const got = e.clipboardData?.getData('text/plain'); if (got?.trim()) { e.preventDefault(); use(parseText(got)); } }} />
          {text.trim() && <div><button class="btn small-btn" onClick={() => use(parseText(text))}>Look at these rows</button></div>}
          {why && <div class="small bad" role="alert">{why}</div>}
        </>
      )}
    </Panel>
  );
}

/** Rows shown to check. */
const LOOK = 6;

function CheckRows({ t, block, pasted, close }: { t: TableNow; block: string[][]; pasted?: FromElsewhere; close: () => void }) {
  // Columns that one formula fills in can't take anything.
  const goals = useMemo(() => t.columns.filter((c) => (c.name || !c.empty) && !t.facts[c.index]?.filled && !(t.tracking && c.index > 0 && t.automatic(c))).map((c): Goal => ({ c, names: t.namesOf(c) })), [t.columns, t.facts]);
  const wide = Math.max(...block.map((l) => l.length));
  const columns = Array.from({ length: wide }, (_, j) => j).filter((j) => block.some((l) => l[j]?.trim()));
  const [headed, setHeaded] = useState(() => startsWithHeadings(block, goals, t.today));
  const lines = useMemo(() => (headed ? block.slice(1) : block), [headed, block]);
  const from = headed ? 2 : 1;

  const guess = useMemo((): (Goal | undefined)[] => {
    if (headed) {
      const heads = Array.from({ length: wide }, (_, j) => block[0][j] ?? '');
      return matchDates(matchHeadings(heads, goals, t.files, (g) => colName(g.c)), lines, goals, t.today, (j) => t.files[headingKey(heads[j])] === '');
    }
    // One after the other from the cell you pasted in: as shown here, or as in the sheet when some are hidden here.
    const inPlace = (list: TableColumn[]) => { const n = pasted ? list.indexOf(pasted.c) : 0; return Array.from({ length: wide }, (_, j) => goals.find((g) => g.c === list[n + j])); };
    const fits = (to: (Goal | undefined)[]) => { const got = readRows(lines.slice(0, 50), to, (c, text) => read(c, text, t.today), t.today); return got.rows.reduce((n, r) => n + [...r.cells].filter(([i, v]) => { const kind = t.columns.find((c) => c.index === i)!.kind; return (typeof v === 'number') === (kind !== 'text' && kind !== 'tick'); }).length, 0) - got.bad.length; };
    const [here, sheet] = [inPlace(t.tracking && !pasted ? t.columns : t.visible), inPlace(t.columns)];
    return fits(here) >= fits(sheet) ? here : sheet;
  }, [headed]);
  const [own, setOwn] = useState<Map<number, string>>(new Map());
  const to = useMemo(() => guess.map((g, j) => (own.has(j) ? goals.find((x) => x.c.letter === own.get(j)) : g)), [guess, own]);
  // A column only takes one of them.
  const pick = (j: number, letter: string) => setOwn((had) => new Map([...had, ...to.flatMap((g, k): [number, string][] => (k !== j && letter && g?.c.letter === letter ? [[k, '']] : [])), [j, letter]]));

  const newest = !!t.sort?.down && dateColumn({ columns: t.columns })?.index === t.sort.index;
  const [over, setOver] = useState(() => !!pasted && (t.tracking || !to.some((g) => g && g.c === dateColumn({ columns: t.columns }))));
  // Sheets run from older to newer, this page mostly the other way.
  const [up, setUp] = useState(newest || t.tracking);
  const [replace, setReplace] = useState(false);
  const plan = useMemo(() => rowsIn(t, lines, to, from, { over, at: pasted?.line, up, replace }), [lines, to, over, up, replace, t.shown, t.changes, t.facts]);
  const { way, puts, rows, bad, notes, differ, needs } = plan;
  const fills = puts.every((x) => isBlank(t.at(x.line, x.c.index)));

  const done = () => {
    if (headed && own.size) t.keepFiles(Object.fromEntries([...own.keys()].filter((j) => block[0][j]?.trim()).map((j) => [headingKey(block[0][j]), to[j] ? colName(to[j]!.c) : ''])));
    if (way === 'new') { if (t.add(rows.map((r) => r.cells))) close(); return; }
    const on = [...new Set(puts.map((x) => x.line))];
    const did = fills ? 'filled in' : 'changed';
    if (t.put('pasted', on.length === 1 ? `${t.nameOf(on[0])}: ${puts.length === 1 ? t.called(puts[0].c) : count(puts.length, 'cell')} ${did}` : `${count(puts.length, 'cell')} ${did}, ${t.tracking ? count(on.length, 'day') : rowsOf(on.length)}`, puts)) close();
  };
  const shown = lines.slice(0, LOOK).map((l, i) => ({ l, i, goes: plan.goes(i), read: plan.read[i] }));
  const wrong = new Set(bad.map((x) => `${x.line} ${x.c.index}`));
  const groups = [...new Set(goals.map((g) => g.c.group))];
  const options = (list: Goal[]) => list.map((g) => <option key={g.c.letter} value={g.c.letter}>{t.called(g.c)}</option>);
  const n = way === 'new' ? rows.length : puts.length;
  const homeless = headed ? columns.filter((j) => !to[j] && !own.has(j) && block[0][j]?.trim() && t.files[headingKey(block[0][j])] == null).map((j) => `“${block[0][j].trim()}”`) : [];
  return (
    <>
      {pasted && !t.tracking && <Choice say="Put it" a="Over what's there" b="In new rows" first={over} pick={setOver} />}
      <div class="table-wrap rows-look">
        <table class="data">
          <thead>
            <tr>
              <th>{way === 'new' ? 'Row' : 'Goes to'}</th>
              {columns.map((j) => (
                <th key={j}>
                  {headed && <small>{block[0][j] || '(no heading)'}</small>}
                  <select aria-label={`Column for ${headed && block[0][j] ? block[0][j] : `column ${j + 1}`}`} class={to[j] ? undefined : 'none'} value={to[j]?.c.letter ?? ''} onChange={(e) => pick(j, e.currentTarget.value)}>
                    <option value="">Leave out</option>
                    {groups.length > 1 ? groups.map((g) => <optgroup key={g} label={g || 'Others'}>{options(goals.filter((x) => x.c.group === g))}</optgroup>) : options(goals)}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ l, i, goes, read: r }) => (
              <tr key={i} class={!needs && goes.out ? 'out' : undefined}>
                <td>{needs ? i + from : goes.name || 'Out'}</td>
                {columns.map((j) => {
                  const c = to[j]?.c;
                  const v = c && r?.cells.get(c.index);
                  return <td key={j} class={!c ? 'out' : wrong.has(`${i + from} ${c.index}`) ? 'bad' : undefined}>{c && !isBlank(v) ? show(c, v as Raw, t.today) : l[j]}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > LOOK && <div class="small muted">and {rowsOf(lines.length - LOOK)} more</div>}
      {homeless.length > 0 && <div class="small">No column found for {homeless.slice(0, 6).join(', ')}{homeless.length > 6 && ` and ${homeless.length - 6} more`}. Choose where {homeless.length === 1 ? 'it goes' : 'they go'} above, or leave {homeless.length === 1 ? 'it' : 'them'} out.</div>}
      <Choice say="First row" a="Has the headings" b="Is a row like the others" first={headed} pick={(x) => { setHeaded(x); setOwn(new Map()); }} />
      {way === 'over' && lines.length > 1 && <Choice say="Rows" a={newest || t.tracking ? 'Oldest first' : 'Up from here'} b={newest || t.tracking ? 'Newest first' : 'Down from here'} first={up} pick={setUp} />}
      {way === 'days' && differ > 0 && <label class="row small tick-line"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.currentTarget.checked)} /><span>Also replace {count(differ, 'cell')} that {differ === 1 ? 'holds' : 'hold'} something else now</span></label>}
      {needs ? <div class="small bad" role="alert">{needs}</div> : notes.map((x) => <div key={x} class="small muted">{x}</div>)}
      {!needs && bad.length > 0 && <div class="small bad">Can't be read, so {bad.length === 1 ? 'it stays' : 'they stay'} empty: {bad.slice(0, 3).map((x) => `row ${x.line}, ${x.c.label} (“${x.text.slice(0, 30)}”)`).join(' · ')}{bad.length > 3 && ` · and ${bad.length - 3} more`}</div>}
      <div class="row wrap">
        <button class="btn primary small-btn" disabled={!n || !!needs} onClick={done}>{way === 'new' ? `Add ${rowsOf(n)}` : `${fills ? 'Fill in' : 'Change'} ${count(n, 'cell')}`}</button>
        <button class="btn small-btn" onClick={close}>Cancel</button>
      </div>
    </>
  );
}
