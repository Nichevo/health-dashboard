import { formatWithDay, isoToSerial, type IsoDate } from '../data/dates';

// Looks for days whose scale numbers were probably typed wrong: under each
// other's heading, on two days at once, or with a slip in a digit. Each day is
// held against the days around it, and against itself: weight, body fat, muscle
// and bone have to add up.

/** A column as far as this needs it (see SCALE in data/dailyNumbers). */
export interface NumberDef {
  key: string;
  label: string;
  unit?: string;
  whole?: boolean;
  far: number;
}

/** A day's numbers by column, percentages as 21.4. Null is empty, NaN is text where a number belongs. */
export interface DayNumbers {
  date: IsoDate;
  v: Record<string, number | null | undefined>;
}

export interface Flag {
  kind: 'text' | 'mixed' | 'far' | 'sum' | 'same';
  /** The columns to look at. */
  cells: string[];
  say: string;
  /** Puts the numbers under the headings they fit. */
  fix?: { label: string; moves: { from: string; to: string }[] };
}

/** How far around a day the others are looked at, and how many of them it takes. */
const NEAR_DAYS = 10;
const ENOUGH = 4;
/** Percentage points weight, body fat, muscle and bone may be out: rounding explains about 0.15. */
const SUM_OUT = 0.25;
const SUM_KEYS = ['weight', 'bodyFat', 'muscle', 'bone'];
/** Numbers a day must have in common with the one before, all of them, to look typed twice. */
const SAME_ENOUGH = 7;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const lower = (label: string) => (/^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));
const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const round = (n: number) => String(Number(n.toFixed(1)));
const isNumber = (n: number | null | undefined): n is number => n != null && !Number.isNaN(n);

/** Body fat worked out from the other three, as this kind of scale does it. */
const fatFrom = (d: DayNumbers['v']) => (100 * (d.weight! - d.muscle! - d.bone!)) / d.weight!;
const complete = (d: DayNumbers) => SUM_KEYS.every((k) => isNumber(d.v[k]));

/** Checks days one at a time. `days` are in date order; days without a row may be left out. */
export function dayChecker(days: DayNumbers[], defs: NumberDef[]): { check: (date: IsoDate) => Flag | undefined; usual: (key: string, date: IsoDate) => number | undefined } {
  const at = new Map(days.map((d, i) => [d.date, i]));
  const no = days.map((d) => isoToSerial(d.date));
  const by = new Map(defs.map((d) => [d.key, d]));

  /** What a column usually is around a day, that day left out. */
  const usual = (key: string, date: IsoDate): number | undefined => {
    const i = at.get(date);
    if (i == null) return undefined;
    const near: number[] = [];
    for (const step of [-1, 1]) {
      for (let j = i + step; j >= 0 && j < days.length && Math.abs(no[j] - no[i]) <= NEAR_DAYS; j += step) {
        const n = days[j].v[key];
        if (isNumber(n)) near.push(n);
      }
    }
    return near.length >= ENOUGH ? median(near) : undefined;
  };

  // Not every scale counts the same way: the sum is only held against you when yours has nearly always added up.
  let adds: boolean | undefined;
  const sumsUp = () => {
    if (adds === undefined) {
      const recent = days.filter(complete).slice(-60);
      adds = recent.length >= 10 && recent.filter((d) => Math.abs(fatFrom(d.v) - d.v.bodyFat!) <= SUM_OUT).length >= recent.length * 0.8;
    }
    return adds;
  };

  function check(date: IsoDate): Flag | undefined {
    const i = at.get(date);
    if (i == null) return undefined;
    const v = days[i].v;
    const keys = defs.map((d) => d.key);
    const text = keys.filter((k) => v[k] != null && Number.isNaN(v[k]));
    if (text.length) return { kind: 'text', cells: text, say: `${list(text.map((k) => by.get(k)!.label))} ${text.length > 1 ? "aren't numbers" : "isn't a number"}, so charts skip it.` };

    const around = new Map(keys.map((k) => [k, usual(k, date)]));
    const fits = (n: number, k: string) => {
      const u = around.get(k);
      return u != null && Math.abs(n - u) <= by.get(k)!.far && !(by.get(k)!.whole && !Number.isInteger(n));
    };
    const wrong = keys.filter((k) => isNumber(v[k]) && around.get(k) != null && !fits(v[k]!, k));
    if (wrong.length) {
      const free = keys.filter((k) => v[k] == null);
      const put = onlyWay(wrong.map((k) => ({ key: k, places: [...wrong, ...free].filter((to) => to !== k && fits(v[k]!, to)) })));
      if (put) {
        const name = (k: string) => lower(by.get(k)!.label);
        const swap = put.length === 2 && put[0].to === put[1].from && put[1].to === put[0].from;
        if (swap) return { kind: 'mixed', cells: wrong, say: `Looks mixed up: ${name(put[0].from)} and ${name(put[1].from)} swapped?`, fix: { label: 'Swap them', moves: put } };
        if (put.length === 1) return { kind: 'mixed', cells: wrong, say: `Looks mixed up: is this ${name(put[0].to)}, typed under ${name(put[0].from)}?`, fix: { label: `Move it to ${name(put[0].to)}`, moves: put } };
        return { kind: 'mixed', cells: wrong, say: `Looks mixed up: ${list(wrong.map(name))} typed under the wrong headings?`, fix: { label: 'Put them right', moves: put } };
      }
      const [k] = wrong;
      const more = wrong.length > 1 ? ` ${list(wrong.slice(1).map((x) => by.get(x)!.label))} too.` : '';
      const whole = by.get(k)!.whole && !Number.isInteger(v[k]) && Math.abs(v[k]! - around.get(k)!) <= by.get(k)!.far;
      return { kind: 'far', cells: wrong, say: whole ? `${by.get(k)!.label} is always a whole number.${more}` : `${by.get(k)!.label} is far from the days around it (about ${round(around.get(k)!)}).${more}` };
    }

    if (complete(days[i]) && sumsUp()) {
      const should = fatFrom(v);
      if (Math.abs(should - v.bodyFat!) > SUM_OUT) {
        // Which of the four is off: the one that would fit its neighbours best with the other three left as they are.
        const { weight, bodyFat, muscle, bone } = v as Record<string, number>;
        const others: Record<string, number> = { bodyFat: should, muscle: weight * (1 - bodyFat / 100) - bone, weight: (muscle + bone) / (1 - bodyFat / 100), bone: weight * (1 - bodyFat / 100) - muscle };
        const better = SUM_KEYS.filter((k) => around.get(k) != null)
          .map((k) => ({ k, by: (Math.abs(v[k]! - around.get(k)!) - Math.abs(others[k] - around.get(k)!)) / by.get(k)!.far }))
          .sort((a, b) => b.by - a.by)[0];
        const k = better && better.by > 0.05 ? better.k : undefined;
        const unit = k && by.get(k)!.unit ? (by.get(k)!.unit === '%' ? '%' : ` ${by.get(k)!.unit}`) : '';
        return {
          kind: 'sum', cells: k ? [k] : SUM_KEYS,
          say: k ? `Weight, body fat, muscle and bone don't add up. With the others as they are, ${lower(by.get(k)!.label)} would be ${round(others[k])}${unit}.` : "Weight, body fat, muscle and bone don't add up: one of them is a little off.",
        };
      }
    }

    const before = days[i - 1];
    if (before && no[i - 1] === no[i] - 1) {
      const both = keys.filter((k) => isNumber(v[k]) && isNumber(before.v[k]));
      if (both.length >= SAME_ENOUGH && both.every((k) => v[k] === before.v[k])) return { kind: 'same', cells: both, say: `Exactly the same numbers as ${formatWithDay(before.date)}. Typed on both days?` };
    }
    return undefined;
  }
  return { check, usual };
}

/** Gives every number one of the places it fits, if there is exactly one way to do it. */
function onlyWay(items: { key: string; places: string[] }[]): { from: string; to: string }[] | undefined {
  const found: { from: string; to: string }[][] = [];
  const step = (i: number, taken: string[], so: { from: string; to: string }[]) => {
    if (found.length > 1) return;
    if (i === items.length) { found.push(so); return; }
    for (const to of items[i].places) if (!taken.includes(to)) step(i + 1, [...taken, to], [...so, { from: items[i].key, to }]);
  };
  step(0, [], []);
  return found.length === 1 ? found[0] : undefined;
}
