import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { asText, cellKey, isUndone, overlayOf, rowsOverlay, sameCell, undoOf, type CellEdit, type Change, type NewChange, type NewRow } from '../data/cells';
import { bmiOf, dailyColumns, fractionAt, isBlank, pickedColumns, readTyped, refOf, sayPicked, valueOf, type DailyKind, type Raw, type Typed } from '../data/dailyNumbers';
import { formatWithDay, isoToSerial, todayIso, type IsoDate } from '../data/dates';
import { findColumn, parseColumnRef } from '../data/headers';
import { readFrom, wholeTab } from '../data/snapshot';
import type { Model } from '../data/store';
import { keptFacts, keptTab, readFacts, readTab, rowsToLookAt, worksOut, type TabFacts, type TabRead } from '../data/tableRows';
import { arrange, asOf, findTables, headingRow, isFiltering, read, rowName, seenTable, show, sumUp, trackingTable, usualSort, valueIn, valuesIn, writtenWhole, type Filter, type Format, type Kind, type Sort, type TableColumn, type View } from '../data/tables';
import { TRACKING_TAB } from '../data/tracking';
import { PATTERNS, type NewColumn } from '../google/sheets';
import type { Saved } from './DataCell';
import { UNDO_MS } from './useDaily';

// Everything the Data page shows and does with one table: any tab of the sheet,
// or all columns of Tracking with a row per day.

/** A row on show. Its key stays the same when a new row gets its number. */
export interface Line {
  key: string;
  /** 0 while it isn't in the sheet yet. */
  row: number;
  /** Tracking: the day it's about. */
  day?: IsoDate;
}

export interface Put { line: Line; c: TableColumn; raw: Raw }

/** Rows changed or removed in one go at most, and rows put in. */
export const MOST_ROWS = 1000;
export const MOST_NEW = 2000;

/** Up to this many rows a table has just begun: all its columns show, also the ones without anything in them. */
const NEW_ROWS = 20;

/** A tab that isn't read with every refresh is read again when it was longer ago than this. */
const READ_AGAIN_MS = 5 * 60_000;

/** All rows of a tab, from this device's copy or read now, and what the sheet says about its columns. */
function useRows(model: Model, name: string) {
  const { config, changes } = useApp();
  const sheet = config.healthSheetId!;
  const { snapshot: snap, map } = model;
  const tracking = name === TRACKING_TAB;
  const inCopy = useMemo(() => (tracking ? snap.tracking : wholeTab(snap, name)), [snap, name]);
  const [now, setNow] = useState<TabRead | undefined>(() => keptTab(sheet, name));
  const [failed, setFailed] = useState<string>();
  const [reading, setReading] = useState(false);
  const again = async () => {
    setReading(true);
    setFailed(undefined);
    try { setNow(await readTab(sheet, name)); } catch (e) { setFailed(e instanceof TypeError ? 'No connection.' : e instanceof Error ? e.message : String(e)); }
    setReading(false);
  };
  useEffect(() => { if (!inCopy && (!now || Date.now() - now.at > READ_AGAIN_MS)) void again(); }, [name, !inCopy]);
  // A change that couldn't be done means that the sheet has something else by now. (For the tabs in the copy, that is read again already.)
  const refused = [...changes].reverse().find((c) => c.tab === name && c.state === 'refused')?.id;
  const known = useRef(refused);
  useEffect(() => { if (refused !== known.current && !inCopy) void again(); known.current = refused; }, [refused]);

  const rows = inCopy ?? now?.rows;
  const head = tracking ? map.headerRowCount : rows ? headingRow(rows) + 1 : 0;
  const headings = tracking ? map.columns.map((c) => `${c.group}/${c.name}`).join('|') : rows ? (rows[head - 1] ?? []).map((h) => String(h ?? '')).join('|') : undefined;
  const [facts, setFacts] = useState<TabFacts>({});
  useEffect(() => {
    if (!rows || headings == null) return;
    let left = false;
    void (async () => {
      const had = await keptFacts(sheet, name, headings);
      if (had && !left) setFacts(had.facts);
      if (had && !had.old) return;
      // For Tracking the days around today count the most: later ones are often filled in ahead.
      const lately = tracking ? model.days.filter((d) => d.date <= todayIso()).slice(-31) : [];
      const also = [0, 6, lately.length - 2, lately.length - 1].flatMap((i) => (lately[i] ? [lately[i].row] : []));
      const wide = rows.reduce((n, r) => Math.max(n, r?.length ?? 0), 0);
      const got = await readFacts(sheet, name, headings, rowsToLookAt(head, rows, also), wide);
      if (!left) setFacts(got);
    })().catch(() => { /* No connection: what the sheet works out isn't marked, and saving still leaves it alone. */ });
    return () => { left = true; };
  }, [name, headings]);
  return { rows, head, inCopy: !!inCopy, from: inCopy ? readFrom(snap) : now?.at ?? 0, readAt: inCopy ? undefined : now?.at, facts, reading, failed, again };
}

// ---------- how you left a table ----------

const VIEWS_KEY = 'hd.tableViews';
/** Kept on this device: the order, which columns you hid or brought out, where the columns of a file went, and what a new column is for until something is in it. */
interface KeptView { sort?: { col: string; down: boolean } | null; hidden?: string[]; shown?: string[]; files?: Record<string, string>; kinds?: Record<string, Kind> }
const keptViews = (): Record<string, KeptView> => { try { return JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}') as Record<string, KeptView>; } catch { return {}; } };
const keepView = (id: string, v: KeptView) => { try { localStorage.setItem(VIEWS_KEY, JSON.stringify({ ...keptViews(), [id]: v })); } catch { /* storage unavailable */ } };
/** What a column is remembered by: its heading, which stays when columns are moved. */
export const colName = (c: TableColumn) => `${c.group}/${c.name || c.letter}`;

/** A column of your own. `daily` puts it with your daily numbers. */
export interface NewField { name: string; kind: Kind; band: string; daily: boolean }
/** How Google shows what's in it. The other kinds show the way you type them. */
const FORMATS: Partial<Record<Kind, NewColumn['format']>> = { date: { type: 'DATE', pattern: PATTERNS.DATE }, time: { type: 'TIME', pattern: PATTERNS.TIME }, percent: { type: 'PERCENT', pattern: PATTERNS.PERCENT } };
/** What the daily page has boxes for. */
export const DAILY_KINDS: Kind[] = ['number', 'percent', 'tick', 'text'];

const NOTHING = { cells: new Map<string, Raw>(), gone: new Set<number>(), added: [] as NewRow[] };
const newKey = (x: NewRow) => (x.nth ? `${x.id}.${x.nth}` : x.id);

export type TableNow = ReturnType<typeof useTable>;

/** `id` is a tab's name, or that with ~2 for a second table on it. */
export function useTable(model: Model, id: string) {
  const { changes: all, changeCells, addField: addColumnTo, saveSettings, toast } = useApp();
  const today = todayIso();
  const { snapshot: snap, settings, map } = model;
  const name = snap.tabs.includes(id) ? id : id.replace(/~\d+$/, '');
  const tracking = name === TRACKING_TAB;
  const { rows, head, inCopy, from, readAt, facts, reading, failed, again } = useRows(model, name);

  // ---------- the columns ----------

  const daily = useMemo(() => new Map((tracking ? dailyColumns(map, settings, model.days.filter((d) => d.date <= today).map((d) => snap.tracking[d.row - snap.trackingFirstRow])).columns : []).map((c) => [c.column.index, c])), [tracking, snap, settings, map, today]);
  const tables = useMemo(() => {
    if (!rows) return [];
    const formats = new Map(Object.entries(facts).flatMap(([i, f]): [number, Format][] => (f.format ? [[Number(i), f.format]] : [])));
    return tracking ? [trackingTable(map, rows, formats, new Map([...daily].map(([i, c]): [number, Kind] => [i, c.kind])))] : findTables(name, rows, formats);
  }, [rows, facts, name]);
  const [kept, setKept] = useState<KeptView>(() => keptViews()[id] ?? {});
  const latest = useRef(kept);
  latest.current = kept;
  const keep = (v: (had: KeptView) => KeptView) => { latest.current = { ...latest.current, ...v(latest.current) }; setKept(latest.current); keepView(id, latest.current); };
  const table = useMemo(() => {
    const t = tables.find((x) => x.id === id) ?? tables[0];
    // A new column can't show yet what it's for.
    return t && kept.kinds ? { ...t, columns: t.columns.map((c) => (c.empty && c.kind === 'text' ? { ...c, kind: kept.kinds![colName(c)] ?? c.kind } : c)) } : t;
  }, [tables, id, kept.kinds]);
  const columns = table?.columns ?? [];
  const first = columns[0]?.index ?? 0;
  /** With its band when more columns have the same name: "Pushups Actual". */
  const called = (c: TableColumn) => (c.group && columns.some((x) => x !== c && x.label === c.label) ? `${c.group} ${c.label}` : c.label);
  /** What it may be called in a file from another app. */
  const namesOf = (c: TableColumn) => [c.label, c.group && `${c.group} ${c.label}`, daily.get(c.index)?.label].filter((x): x is string => !!x);

  const [band, setBand] = useState('');
  // A column that was never used is only in the way, except in a table that's just begun.
  const begun = (rows?.length ?? 0) - (table?.head ?? 0) > NEW_ROWS;
  const isHidden = (c: TableColumn) => !!kept.hidden?.includes(colName(c)) || (c.empty && begun && !kept.shown?.includes(colName(c)));
  const visible = columns.filter((c) => !isHidden(c) && (!band || c.group === band));
  const bands = [...new Set(columns.filter((c) => !isHidden(c)).map((c) => c.group).filter(Boolean))];
  const setColumns = (list: TableColumn[], on: boolean) => {
    const names = new Set(list.map(colName));
    keep(({ hidden = [], shown = [] }) => ({ hidden: [...hidden.filter((x) => !names.has(x)), ...(on ? [] : names)], shown: [...shown.filter((x) => !names.has(x)), ...(on ? list.filter((c) => c.empty).map(colName) : [])] }));
  };

  // ---------- the rows, with what changed since the copy was read on top ----------

  const changes = useMemo(() => all.filter((c) => c.tab === name && (!table?.beside || c.table?.first === first)), [all, name, table?.beside, first]);
  const over = useMemo(() => (tracking ? { ...NOTHING, cells: overlayOf(changes, from, map.columns) } : rowsOverlay(changes, name, from)), [changes, from, map]);
  const added = new Map(over.added.map((x) => [newKey(x), x]));
  /** Rows that were put in while you were here, by their number. */
  const names = useRef(new Map<number, string>()).current;
  for (const x of over.added) if (x.row) names.set(x.row, newKey(x));

  const at = (l: Line, index: number): Raw => {
    const key = cellKey(l.day ?? l.row, index);
    if ((l.day || l.row) && over.cells.has(key)) return over.cells.get(key)!;
    if (l.day && index === 0) return isoToSerial(l.day);
    const v = added.has(l.key) ? added.get(l.key)!.was[index - first] : rows?.[l.row - 1]?.[index];
    return isBlank(v) ? null : typeof v === 'number' ? v : asText(v);
  };
  const last = columns[columns.length - 1]?.index ?? 0;
  const found = useMemo((): Line[] => {
    if (!rows || !table) return [];
    if (tracking) {
      const days = new Map(model.days.filter((d) => d.date <= today).map((d) => [d.date, d.row]));
      if (!days.has(today)) days.set(today, 0);
      return [...days].map(([day, row]) => ({ key: day, row, day }));
    }
    const filledIn = new Set([...over.cells].filter(([, v]) => !isBlank(v)).map(([k]) => Number(k.split('|')[0])));
    const out: Line[] = [];
    for (let i = table.head; i < rows.length; i++) {
      const row = i + 1;
      if (over.gone.has(row)) continue;
      let full = filledIn.has(row);
      for (let k = first; !full && k <= last; k++) full = !isBlank(rows[i]?.[k]);
      if (full) out.push({ key: names.get(row) ?? `r${row}`, row });
    }
    for (const x of over.added) out.push({ key: newKey(x), row: x.row });
    return out;
  }, [rows, table, over, today]);
  // The same rows as before are the same list: a changed cell doesn't put them in another order while you're at it.
  const before = useRef<Line[]>([]);
  if (before.current.length !== found.length || found.some((l, i) => l.key !== before.current[i].key || l.row !== before.current[i].row)) before.current = found;
  const lines = before.current;

  // ---------- sorting and filtering ----------

  const [filters, setFilters] = useState<Map<number, Filter>>(new Map());
  const [search, setSearch] = useState('');
  const keptSort = kept.sort && columns.find((c) => colName(c) === kept.sort!.col);
  const sort: Sort | undefined = keptSort ? { index: keptSort.index, down: kept.sort!.down } : kept.sort === null || !table ? undefined : usualSort(table);
  const setSort = (s: Sort | undefined) => { const c = columns.find((x) => x.index === s?.index); keep(() => ({ sort: c ? { col: colName(c), down: s!.down } : null })); };
  const setFilter = (c: TableColumn, f: Filter | undefined) => setFilters((had) => { const next = new Map(had); if (isFiltering(f)) next.set(c.index, f); else next.delete(c.index); return next; });
  const view: View = { sort, filters, search, within: visible };
  const cells = useRef(at);
  cells.current = at;
  const looks = columns.map((c) => `${c.index}${c.kind}`).join(' ');
  const shown = useMemo(() => arrange(lines, (l, i) => cells.current(l, i), columns, view, today), [lines, looks, sort?.index, sort?.down, filters, search, search ? visible.map((c) => c.index).join() : '']);
  /** What a column holds, and how often, in the rows that the other filters let through. */
  const optionsOf = (c: TableColumn) => {
    const others = new Map([...filters].filter(([i]) => i !== c.index));
    return valuesIn(c, arrange(lines, at, columns, { filters: others, search, within: visible }, today).map((l) => at(l, c.index)), today);
  };
  const sumsOf = (c: TableColumn) => (c.kind === 'number' || c.kind === 'percent' ? sumUp(shown.map((l) => valueIn(c, at(l, c.index)))) : undefined);

  // ---------- changing ----------

  const text = (l: Line, c: TableColumn) => show(c, at(l, c.index), today);
  const nameOf = (l: Line) => (l.day ? formatWithDay(l.day) : rowName(columns, (i) => at(l, i), today));
  const auto = (l: Line, c: TableColumn) => !!facts[c.index]?.filled || worksOut(facts[c.index], l.row, isBlank(at(l, c.index)));
  /** A column the sheet fills in for the latest rows, so there's nothing for you to add there. */
  const automatic = (c: TableColumn) => { const l = [...lines].reverse().find((x) => x.row); return !!facts[c.index]?.filled || (!!l && auto(l, c)); };
  /** Nothing in it can be typed: all of it comes from formulas. */
  const fixed = columns.length > 0 && columns.every((c) => facts[c.index]?.filled || (facts[c.index]?.from ?? Infinity) <= head + 1);
  const seen = useMemo(() => table && seenTable(table), [table]);
  const wasIn = (l: Line): Raw[] => seen!.names.map((_, i) => at(l, first + i));
  const tooMany = (n: number, most = MOST_ROWS) => { if (n > most) toast(`That's ${n.toLocaleString()} rows. Do at most ${most.toLocaleString()} at once.`); return n > most; };
  const send = (c: Omit<NewChange, 'table' | 'tab'>) => void changeCells({ ...c, tab: name, table: seen });
  /** Where a row that isn't in the sheet yet comes from. */
  const fromChange = (l: Line): Pick<Change, 'of' | 'nth'> => { const x = added.get(l.key)!; return { of: x.id, ...(x.nth ? { nth: x.nth } : {}) }; };

  const edit = ({ line, c, raw }: Put): CellEdit => ({
    day: line.day ?? '', label: called(c), column: { name: c.name, group: c.group, letter: c.letter }, as: asOf(c.kind), before: at(line, c.index), after: raw, ...(line.day ? {} : { row: line.row }),
  });
  /** Keeps a change of these cells, leaving out those that stay the same. */
  const put = (kind: Change['kind'], what: string, puts: Put[]): boolean => {
    const edits = puts.filter((x) => !auto(x.line, x.c)).map((x) => ({ line: x.line, e: edit(x) })).filter(({ e }) => !sameCell(e.before, e.after));
    const on = [...new Set(edits.map((x) => x.line))];
    if (!on.length || tooMany(on.length)) return false;
    if (tracking) {
      // The BMI follows the weight, as on the daily page.
      const [kg, bmi] = [...daily.values()].filter((c) => c.key === 'weight' || c.auto);
      const also = kg && bmi ? edits.filter(({ e, line }) => e.column.letter === kg.column.letter && !edits.some((x) => x.line === line && x.e.column.letter === bmi.column.letter)).map(({ line, e }): CellEdit => {
        const n = valueOf(kg, e.after);
        return { day: line.day!, label: bmi.label, column: { name: bmi.column.name, group: bmi.column.group, letter: bmi.column.letter }, as: 'number', before: at(line, bmi.column.index), after: n == null || Number.isNaN(n) ? null : bmiOf(n, settings.heightM!), quiet: true };
      }).filter((e) => !sameCell(e.before, e.after)) : [];
      void changeCells({ kind, what, cells: [...edits.map((x) => x.e), ...also] });
      return true;
    }
    const inSheet = on.filter((l) => l.row);
    if (inSheet.length) send({ kind, what, cells: edits.filter((x) => x.line.row).map((x) => x.e), rows: inSheet.map((l) => ({ row: l.row, was: wasIn(l) })) });
    for (const l of on.filter((x) => !x.row)) send({ kind, what, cells: edits.filter((x) => x.line === l).map((x) => x.e), rows: [{ row: 0, was: wasIn(l) }], ...fromChange(l) });
    return true;
  };
  const readCell = (l: Line, c: TableColumn, typed: string): Typed => {
    // Older rows can hold a percentage as 21.4 instead of 0.214.
    const plain = c.kind === 'percent' && !!rows && !fractionAt(rows, (l.row || rows.length) - 1, c.index);
    const known = daily.get(c.index);
    if (known) return readTyped(known, typed, !plain);
    const got = read(c, typed, today);
    return got.ok && plain && typeof got.raw === 'number' ? { ok: true, raw: Number((got.raw * 100).toFixed(6)) } : got;
  };
  const save = (l: Line, c: TableColumn, typed: string): Saved => {
    const got = readCell(l, c, typed);
    if (!got.ok) return got;
    put('typed', `${nameOf(l)}: ${called(c)} ${got.raw == null ? 'cleared' : isBlank(at(l, c.index)) ? 'added' : 'changed'}`, [{ line: l, c, raw: got.raw }]);
    return { ok: true, text: show(c, got.raw, today) };
  };
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  const clear = (list: { line: Line; c: TableColumn }[]) => {
    const full = list.filter((x) => !auto(x.line, x.c) && !isBlank(at(x.line, x.c.index)));
    const on = new Set(full.map((x) => x.line));
    if (on.size) put('cleared', on.size === 1 ? `${nameOf(full[0].line)}: ${full.length === 1 ? called(full[0].c) : count(full.length, 'cell')} cleared` : `${count(full.length, 'cell')} in ${on.size} rows cleared`, full.map((x) => ({ ...x, raw: null })));
  };
  /** Puts rows in below the last one. Each holds what goes in some of the columns, by their place. */
  const add = (list: Map<number, Raw>[]): boolean => {
    if (!seen || !list.length || tooMany(list.length, MOST_NEW)) return false;
    const was = list.map((x) => seen.names.map((_, i) => x.get(first + i) ?? null));
    const twins = lines.filter((l) => was[0].every((v, i) => sameCell(at(l, first + i), v))).length;
    const one = rowName(columns, (i) => was[0][i - first], today);
    send({ kind: 'added', what: list.length === 1 ? `${one} added` : `${list.length} rows added`, cells: [], whole: 'in', rows: was.map((r, i) => ({ row: 0, was: r, ...(i ? {} : { twins }) })) });
    return true;
  };
  const remove = (list: Line[]): boolean => {
    if (!list.length || tooMany(list.length)) return false;
    const what = `${list.length === 1 ? nameOf(list[0]) : `${list.length} rows`} removed`;
    const inSheet = list.filter((l) => l.row);
    if (inSheet.length) send({ kind: 'removed', what, cells: [], whole: 'out', rows: inSheet.map((l) => ({ row: l.row, was: wasIn(l) })) });
    // The last one of a few that were added together goes first: they're counted from the first.
    const waiting = list.filter((l) => !l.row).map((l) => ({ l, from: fromChange(l) })).sort((a, b) => (b.from.nth ?? 0) - (a.from.nth ?? 0));
    for (const { l, from } of waiting) send({ kind: 'removed', what, cells: [], whole: 'out', rows: [{ row: 0, was: wasIn(l) }], ...from });
    return true;
  };

  // ---------- a column of your own ----------

  /** Only to the right of everything, and not where the app or a device feed writes whole rows. */
  const canAdd = !!table && head > 0 && !fixed && table.id === tables[tables.length - 1].id && (tracking || !writtenWhole(name, settings.tabs));
  const picks = pickedColumns(settings.raw.daily_columns);
  const addField = async (f: NewField): Promise<void> => {
    const taken = columns.find((c) => c.name.toLowerCase() === f.name.toLowerCase() && (!tracking || c.group.toLowerCase() === f.band.toLowerCase()));
    if (taken) throw new Error(`There is a column “${taken.name}” already.`);
    const index = Math.max(tracking ? map.columns.length : 0, rows!.reduce((n, r) => Math.max(n, r?.length ?? 0), 0));
    const band = tracking ? f.band : '';
    const own = { name: f.name, group: band };
    // It's empty, which would hide it.
    const known = `${band}/${f.name}`;
    keep(({ shown = [], kinds }) => ({ shown: [...shown, known], kinds: { ...kinds, [known]: f.kind } }));
    await addColumnTo(name, { index, head, name: f.name, ...(band ? { band } : {}), ...(FORMATS[f.kind] ? { format: FORMATS[f.kind] } : {}) }, f.daily ? { daily_columns: sayPicked([...picks, { ref: refOf(own), kind: f.kind as DailyKind }]) } : undefined);
    if (!inCopy) await again();
  };
  /** Whether a column of Tracking is on the daily page because you put it there ("on"), could be ("off"), or is there anyway. */
  const onDaily = (c: TableColumn): 'on' | 'off' | undefined => (!tracking || !c.name || c.index === 0 || !DAILY_KINDS.includes(c.kind) || automatic(c) ? undefined : daily.get(c.index)?.picked ? 'on' : daily.has(c.index) ? undefined : 'off');
  const setDaily = (c: TableColumn, on: boolean) => {
    const rest = picks.filter((x) => findColumn(map, parseColumnRef(x.ref)).column?.index !== c.index);
    saveSettings({ daily_columns: sayPicked(on ? [...rest, { ref: refOf(c), kind: c.kind as DailyKind }] : rest) })
      .then(() => toast(on ? `${c.label} is with your daily numbers now` : `${c.label} isn't with your daily numbers any more`)).catch((e) => toast(e instanceof Error ? e.message : String(e)));
  };

  /** What a cell of a change holds, for "See changes". */
  const say = (e: Pick<CellEdit, 'as'>, v: Raw) => (isBlank(v) ? 'empty' : show({ kind: e.as, places: 2 }, v, today));
  const newest = changes[changes.length - 1];
  const lastDone = [...changes].reverse().find((c) => c.kind !== 'undone' && c.state !== 'refused' && !isUndone(changes, c.id));
  return {
    id, name, tracking, today, table, beside: tables, columns, visible, bands, band, setBand, isHidden, setColumns, called, namesOf, facts, fixed,
    files: kept.files ?? {}, keepFiles: (v: Record<string, string>) => keep(({ files }) => ({ files: { ...files, ...v } })),
    loading: !rows && !failed, reading, failed, again, /** When a tab that isn't read with every refresh was last read. */ readAt,
    lines, shown, sort, setSort, filters, setFilter, clearFilters: () => { setFilters(new Map()); setSearch(''); }, search, setSearch, optionsOf, sumsOf,
    at, text, nameOf, auto, automatic, readCell, put, save, clear, add, remove,
    canAdd, addField, onDaily, setDaily,
    changes, say, newest, lastDone: lastDone && Date.now() - lastDone.at < UNDO_MS ? lastDone : undefined,
    undo: (c: Change) => void changeCells(undoOf(c)), undone: (c: Change) => isUndone(changes, c.id),
  };
}
