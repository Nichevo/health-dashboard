import { useMemo } from 'preact/hooks';
import { useApp } from '../state';
import { likelyNumbers } from '../calc/likely';
import { dayChecker, type DayNumbers, type Flag } from '../calc/mixedUp';
import { cellKey, isUndone, overlayOf, sameCell, undoOf, type CellEdit, type Change } from '../data/cells';
import { bmiOf, dailyColumns, fractionAt, isBlank, readTyped, sayCell, showCell, valueOf, type DailyColumn, type Raw, type Typed } from '../data/dailyNumbers';
import { addDays, daysBetween, formatWithDay, todayIso, type IsoDate } from '../data/dates';
import { parseDateList } from '../data/settings';
import { readFrom } from '../data/snapshot';
import type { Model } from '../data/store';
import { show } from '../data/tables';
import { TRACKING_TAB } from '../data/tracking';
import type { Saved } from './DataCell';

// Everything the Data page shows and does with your daily numbers, whether as
// one day (phones) or many days at once.

/** Days in a row without a row in the sheet, shown as one line. */
export interface Gap { from: IsoDate; to: IsoDate }
export const isGap = (x: IsoDate | Gap): x is Gap => typeof x !== 'string';

/** How long the Undo button reaches back. */
export const UNDO_MS = 2 * 3600_000;

/** Longer stretches without rows (a year you didn't track) aren't listed day by day. */
const LONG_GAP = 31;

/** How many days back a day with only a weight still gets likely numbers for the rest. */
const LIKELY_DAYS = 7;

/** Today and every day before it, newest first. `dates` are the days with a row, in order. */
export function listDays(dates: IsoDate[], today: IsoDate): (IsoDate | Gap)[] {
  const out: (IsoDate | Gap)[] = [today];
  let next = today;
  for (const d of dates.filter((x) => x < today).reverse()) {
    const between = daysBetween(d, next) - 1;
    if (between > LONG_GAP) out.push({ from: addDays(d, 1), to: addDays(next, -1) });
    else for (let i = 1; i <= between; i++) out.push(addDays(next, -i));
    if (d !== next) out.push(d);
    next = d;
  }
  return out;
}

/** One cell to change, with the value it should hold. */
export interface Put { day: IsoDate; c: DailyColumn; raw: Raw }

/** Labels in the middle of a sentence; the names of your own habits stay as you wrote them. */
export const inText = (c: DailyColumn) => (c.scale && !/^[A-Z]{2}/.test(c.label) ? c.label[0].toLowerCase() + c.label.slice(1) : c.label);

export type Daily = ReturnType<typeof useDaily>;

export function useDaily(model: Model) {
  const { changes: all, changeCells, saveSettings, toast } = useApp();
  const today = todayIso();
  const { snapshot: snap, settings, map } = model;
  const rows = snap.tracking;
  const changes = useMemo(() => all.filter((c) => c.tab === TRACKING_TAB), [all]);

  const rowAt = useMemo(() => new Map(model.days.map((d) => [d.date, d.row - snap.trackingFirstRow])), [model.days, snap]);
  const days = useMemo(() => listDays(model.days.map((d) => d.date), today), [model.days, today]);
  const { columns: cols, missing } = useMemo(() => dailyColumns(map, settings, model.days.filter((d) => d.date <= today).map((d) => rows[d.row - snap.trackingFirstRow])), [map, settings, snap, today]);
  const scale = useMemo(() => cols.filter((c) => c.scale), [cols]);
  /** What isn't from the scale: habits, chores, comments. */
  const activities = useMemo(() => cols.filter((c) => !c.scale), [cols]);
  const typed = useMemo(() => scale.filter((c) => !c.auto), [scale]);
  const bmi = cols.find((c) => c.key === 'bmi' && c.auto);
  const weight = cols.find((c) => c.key === 'weight');

  // What the sheet had when it was last read, with the changes made since on top.
  const over = useMemo(() => overlayOf(changes, readFrom(snap), map.columns), [changes, snap]);
  const inSheet = (day: IsoDate, c: DailyColumn): Raw => {
    const v = rows[rowAt.get(day) ?? -1]?.[c.column.index];
    return isBlank(v) ? null : typeof v === 'number' ? v : String(v);
  };
  const raw = (day: IsoDate, c: DailyColumn): Raw => {
    const key = cellKey(day, c.column.index);
    return over.has(key) ? over.get(key)! : inSheet(day, c);
  };
  /** The same, with the BMI worked out where the sheet has none. */
  const shown = (day: IsoDate, c: DailyColumn): Raw => {
    const v = raw(day, c);
    if (c !== bmi || !weight || !isBlank(v)) return v;
    const kg = valueOf(weight, raw(day, weight));
    return kg == null || Number.isNaN(kg) ? null : bmiOf(kg, settings.heightM!);
  };

  const numbers = (day: IsoDate, of: typeof raw): DayNumbers => ({ date: day, v: Object.fromEntries(typed.map((c) => [c.key, valueOf(c, of(day, c))])) });
  const listed = useMemo(() => days.filter((x): x is IsoDate => !isGap(x)).reverse(), [days]);
  const base = useMemo(() => new Map(listed.map((day) => [day, numbers(day, inSheet)])), [listed, typed, snap]);
  const checker = useMemo(() => {
    const now = new Map(base);
    for (const key of over.keys()) { const day = key.slice(0, 10); if (now.has(day)) now.set(day, numbers(day, raw)); }
    return dayChecker([...now.values()], typed.map((c) => c.def!));
  }, [base, over]);
  const right = useMemo(() => new Set(parseDateList(settings.raw.days_checked)), [settings]);
  const flags = useMemo(() => new Map<IsoDate, Flag | undefined>(), [checker, right]);
  /** What looks wrong about a day, unless you said that it's right. */
  const flag = (day: IsoDate): Flag | undefined => {
    if (!flags.has(day)) flags.set(day, right.has(day) ? undefined : checker.check(day));
    return flags.get(day);
  };
  const empty = (day: IsoDate) => typed.every((c) => isBlank(raw(day, c)));
  /** A number that's missing on a past day, when the days around it do have one. */
  const lacks = (day: IsoDate, c: DailyColumn) => day < today && c.scale && !c.auto && isBlank(raw(day, c)) && checker.usual(c.key, day) != null;
  const missed = (day: IsoDate) => empty(day) && typed.some((c) => lacks(day, c));

  /**
   * What the scale most likely showed for the numbers of a day that has a weight
   * but not the rest, as typed. Older days only get them once you add the weight
   * here. `kg` is a weight that was just saved and isn't in the sheet's copy yet.
   */
  const guessed = useMemo(() => new Map<string, Map<string, string>>(), [checker]);
  const likely = (day: IsoDate, kg?: number | null): Map<string, string> => {
    const id = `${day} ${kg ?? ''}`;
    let got = guessed.get(id);
    if (!got) {
      const v = numbers(day, raw).v;
      const fresh = day >= addDays(today, -LIKELY_DAYS) || (!!weight && over.has(cellKey(day, weight.column.index)));
      const past = fresh ? listed.filter((x) => x < day).slice(-150).map((x) => numbers(x, raw)) : [];
      const found = likelyNumbers(day, past, { ...v, weight: kg ?? v.weight }, typed.map((c) => c.def!));
      got = new Map(typed.flatMap((c) => (found.has(c.key) ? [[c.key, showCell(c, found.get(c.key)!)] as const] : [])));
      guessed.set(id, got);
    }
    return got;
  };

  // ---------- changing ----------

  const edit = ({ day, c, raw: after }: Put): CellEdit => ({
    day, label: c.label, column: { name: c.column.name, group: c.column.group, letter: c.column.letter },
    as: c.kind === 'number' || c.kind === 'percent' ? c.kind : 'text', before: raw(day, c), after, ...(c.auto ? { quiet: true } : {}),
  });
  /** Keeps a change of these cells, leaving out the ones that stay the same. The BMI follows the weight. */
  const put = (kind: Change['kind'], what: string, cells: Put[]): boolean => {
    const all = [...cells];
    if (bmi) for (const x of cells) {
      if (x.c !== weight || all.some((y) => y.c === bmi && y.day === x.day)) continue;
      const kg = valueOf(x.c, x.raw);
      all.push({ day: x.day, c: bmi, raw: kg == null || Number.isNaN(kg) ? null : bmiOf(kg, settings.heightM!) });
    }
    const edits = all.map(edit).filter((e) => !sameCell(e.before, e.after));
    if (!edits.some((e) => !e.quiet)) return false;
    void changeCells({ kind, what, cells: edits });
    return true;
  };
  const read = (day: IsoDate, c: DailyColumn, text: string): Typed => readTyped(c, text, fractionAt(rows, rowAt.get(day) ?? rows.length, c.column.index));
  /** Saves what was typed in a cell. Says why when it can't be right. */
  const type = (day: IsoDate, c: DailyColumn, text: string): Typed => {
    const got = read(day, c, text);
    if (got.ok) {
      const had = !isBlank(raw(day, c));
      put('typed', `${formatWithDay(day)}: ${inText(c)} ${got.raw == null ? 'cleared' : had ? 'changed' : 'added'}`, [{ day, c, raw: got.raw }]);
    }
    return got;
  };

  /** The same, for a box to type in. */
  const save = (day: IsoDate, c: DailyColumn, text: string): Saved => { const got = type(day, c, text); return got.ok ? { ok: true, text: showCell(c, got.raw) } : got; };

  /** "That's what the scale says": the likely numbers of a day become its numbers. */
  const saveLikely = (day: IsoDate, kg?: number | null) => {
    const cells = [...likely(day, kg)].flatMap(([key, text]): Put[] => {
      const c = typed.find((x) => x.key === key)!;
      const got = read(day, c, text);
      return got.ok ? [{ day, c, raw: got.raw }] : [];
    });
    put('typed', `${formatWithDay(day)}: ${cells.length === 1 ? inText(cells[0].c) : `the other ${cells.length} numbers`} added`, cells);
  };

  const count = (n: number) => `${n} ${n === 1 ? 'number' : 'numbers'}`;
  const inSet = (habits: boolean) => (habits ? cols : scale);
  /** Habits and comments of two days on one: neither is lost. */
  const both = (a: Raw, b: Raw): Raw => (isBlank(a) ? b : isBlank(b) || sameCell(a, b) ? a : `${b}, ${a}`);
  const move = (from: IsoDate, to: IsoDate, habits = false) => put('moved', `${formatWithDay(from)} moved to ${formatWithDay(to)}`, inSet(habits).flatMap((c) => {
    const v = raw(from, c);
    return [{ day: from, c, raw: null }, { day: to, c, raw: c.scale ? v : c.kind === 'text' ? both(v, raw(to, c)) : v ?? raw(to, c) }];
  }));
  const swap = (a: IsoDate, b: IsoDate, habits = false) => put('swapped', `${formatWithDay(a)} and ${formatWithDay(b)} swapped`, inSet(habits).flatMap((c) => [{ day: a, c, raw: raw(b, c) }, { day: b, c, raw: raw(a, c) }]));
  const clear = (cells: { day: IsoDate; c: DailyColumn }[]) => {
    const full = cells.filter((x) => !x.c.auto && !isBlank(raw(x.day, x.c)));
    const on = [...new Set(full.map((x) => x.day))];
    put('cleared', on.length === 1 ? `${formatWithDay(on[0])}: ${full.length === 1 ? inText(full[0].c) : count(full.length)} cleared` : `${count(full.length)} on ${on.length} days cleared`, full.map((x) => ({ ...x, raw: null })));
  };
  /** Puts a day's numbers under other headings (see Flag.fix). */
  const fix = (day: IsoDate, f: Flag) => {
    const at = (key: string) => typed.find((c) => c.key === key)!;
    const out = new Map(f.fix!.moves.map((m): [string, Put] => [m.from, { day, c: at(m.from), raw: null }]));
    for (const m of f.fix!.moves) {
      const n = valueOf(at(m.from), raw(day, at(m.from)));
      out.set(m.to, { day, c: at(m.to), raw: at(m.to).kind === 'percent' && fractionAt(rows, rowAt.get(day) ?? rows.length, at(m.to).column.index) ? Number((n! / 100).toFixed(6)) : n });
    }
    put('swapped', `${formatWithDay(day)}: ${f.fix!.moves.length === 2 ? `${f.fix!.moves.map((m) => inText(at(m.from))).join(' and ')} swapped` : 'numbers put under the right headings'}`, [...out.values()]);
  };
  const undo = (c: Change) => void changeCells(undoOf(c));
  /** "It's right": the day isn't marked again, on any device. */
  const itsRight = (day: IsoDate) => {
    saveSettings({ days_checked: [...right, day].sort().join(', ') }).then(() => toast(`${formatWithDay(day)} won't be marked again`)).catch((e) => toast(e instanceof Error ? e.message : String(e)));
  };

  // ---------- telling ----------

  /** What a column held on the days before this one, oldest first. */
  const before = (day: IsoDate, c: DailyColumn, most: number): string[] =>
    listed.filter((x) => x < day && x >= addDays(day, -most)).map((x) => raw(x, c)).filter((v) => !isBlank(v)).map(String);
  /** The last time before this day that a column was filled in. */
  const lastBefore = (day: IsoDate, c: DailyColumn): { day: IsoDate; text: string } | undefined => {
    for (let i = 1; i <= 14; i++) {
      const d = addDays(day, -i);
      const v = shown(d, c);
      if (!isBlank(v)) return { day: d, text: showCell(c, v) };
    }
    return undefined;
  };
  /** A day's numbers in a line: "80.2 kg, body fat 23.9%, water 54.3% and 6 more". */
  const inLine = (day: IsoDate) => {
    const has = typed.filter((c) => !isBlank(raw(day, c))).map((c) => `${c.key === 'weight' ? '' : `${inText(c)} `}${sayCell(c, raw(day, c))}`);
    return has.length > 4 ? `${has.slice(0, 3).join(', ')} and ${has.length - 3} more` : has.join(', ');
  };
  /** What a cell of a change holds, for "See changes". */
  const say = (e: CellEdit, v: Raw) => {
    const c = cols.find((x) => x.column.name === e.column.name && x.column.group === e.column.group);
    return isBlank(v) ? 'empty' : c ? sayCell(c, v) : show({ kind: e.as, places: 2 }, v);
  };
  const newest = changes[changes.length - 1];
  // What Undo undoes: the last change of the past couple of hours that still stands. Older ones are under "See changes".
  const lastDone = [...changes].reverse().find((c) => c.kind !== 'undone' && c.state !== 'refused' && !isUndone(changes, c.id));

  return {
    today, days, cols, scale, activities, typed, missing, changes, say, newest, lastDone: lastDone && Date.now() - lastDone.at < UNDO_MS ? lastDone : undefined,
    raw, shown, text: (day: IsoDate, c: DailyColumn) => showCell(c, shown(day, c)),
    flag, empty, lacks, missed, usual: checker.usual, lastBefore, before, inLine,
    likely, saveLikely, read, type, save, put, move, swap, clear, fix, undo, itsRight,
    undone: (c: Change) => isUndone(changes, c.id),
    waiting: changes.filter((c) => c.state === 'waiting').length,
  };
}
