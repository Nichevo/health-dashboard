import { describe, expect, it } from 'vitest';
import { bmiOf, dailyColumns, fractionAt, hasScale, readTyped, sayCell, showCell, valueOf, type DailyColumn } from '../src/data/dailyNumbers';
import { buildHeaderMap } from '../src/data/headers';

// Made-up rows only. Which columns the Data page shows, how the sheet holds
// them, and how what you type is read.

const heads = [
  ['', 'Measures', '', '', '', '', '', '', '', '', '', '', 'Rewards', '', 'Other Habits', '', '', '', 'Vits'],
  ['Date', 'Weight (Kg)', 'BMI', 'BF%', 'Water', 'Protein', 'Basal metabolism (kcal)', 'Visceral Fat', 'Muscle (kg)', 'Bone mass (kg)', 'Body age', 'Fat (kg)', 'Rules', 'Comments', 'Chess', 'Lawns', 'Violin', '', 'Protein'],
];
const map = buildHeaderMap(heads);
const settings = { columns: {} as Record<string, string>, heightM: 1.8 };
/** A row with these values by heading. */
const row = (v: Record<string, unknown>) => heads[1].map((h) => v[h] ?? '');
const rows = [row({ Violin: 'x' }), ...Array.from({ length: 200 }, (_, i) => row({ Chess: 'x', Lawns: i % 9 ? '' : 'Front lawn' }))];
const { columns, missing } = dailyColumns(map, settings, rows);
const col = (key: string) => columns.find((c) => c.key === key)!;

describe('the columns of the Data page', () => {
  it("finds the scale's numbers, the habits you use and your comments by their headings", () => {
    expect(columns.map((c) => c.label)).toEqual(['Weight', 'Body fat', 'Water', 'Protein', 'Metabolism', 'Visceral', 'Muscle', 'Bone', 'Body age', 'BMI', 'Chess', 'Lawns', 'Comments']);
    expect(missing).toEqual([]);
    // The one from the scale, not the powder of the same name.
    expect(col('bodyProtein').column.index).toBe(5);
  });

  it('shows a habit as a tick box when it is only ever x, and as text otherwise', () => {
    expect(col('habit:Chess').kind).toBe('tick');
    expect(col('habit:Lawns').kind).toBe('text');
  });

  it('works out the BMI only when it knows your height', () => {
    expect(col('bmi').auto).toBe(true);
    expect(dailyColumns(map, { ...settings, heightM: undefined }, rows).columns.find((c) => c.key === 'bmi')!.auto).toBe(false);
    // 24.69 shows as 24.6 on a scale.
    expect([bmiOf(81, 1.8), bmiOf(80, 1.8)]).toEqual([25, 24.6]);
  });

  it("follows a column you pointed the app at, and says which it can't find", () => {
    const other = buildHeaderMap([['', 'Measures', ''], ['Date', 'Weight (Kg)', 'Wasser']]);
    const own = dailyColumns(other, { ...settings, columns: { water: 'Wasser' } }, []);
    expect(own.columns.map((c) => [c.key, c.column.index])).toEqual([['weight', 1], ['water', 2]]);
    expect(own.missing).toContain('Body fat');
    expect(own.missing).not.toContain('Water');
  });

  it('knows whether there is more than the weight to type', () => {
    expect(hasScale(map, settings)).toBe(true);
    expect(hasScale(buildHeaderMap([['Date', 'Weight (Kg)']]), settings)).toBe(false);
  });
});

describe('what cells hold', () => {
  it('reads and shows percentages the same whether held as 0.214 or 21.4', () => {
    expect([valueOf(col('bodyFat'), 0.214), valueOf(col('bodyFat'), 21.4)]).toEqual([21.4, 21.4]);
    expect([showCell(col('bodyFat'), 0.21), showCell(col('bodyFat'), 21.45), sayCell(col('bodyFat'), 0.214)]).toEqual(['21.0', '21.45', '21.4%']);
  });

  it('shows the decimals the scale gives, and never more than two', () => {
    expect([showCell(col('weight'), 80), showCell(col('weight'), 80.123456), showCell(col('metabolism'), 1650), sayCell(col('weight'), 80.2)]).toEqual(['80.0', '80.12', '1650', '80.2 kg']);
  });

  it('shows text in a number column as it is, and calls it not a number', () => {
    expect(showCell(col('bodyFat'), '24.1%%')).toBe('24.1%%');
    expect(valueOf(col('bodyFat'), '24.1%%')).toBeNaN();
    expect(valueOf(col('bodyFat'), '')).toBeNull();
  });
});

describe('what you type', () => {
  const typed = (c: DailyColumn, t: string, fraction?: boolean) => readTyped(c, t, fraction);
  it('takes decimal points and commas, thousands, units and stray spaces', () => {
    expect(['80.2', '80,2', ' 80.2 kg '].map((t) => typed(col('weight'), t))).toEqual(Array(3).fill({ ok: true, raw: 80.2 }));
    expect(['1650', '1,650', '1 650 kcal'].map((t) => typed(col('metabolism'), t))).toEqual(Array(3).fill({ ok: true, raw: 1650 }));
  });

  it('holds percentages the way the rows around them do', () => {
    expect(['21.4', '21.4%', '0.214'].map((t) => typed(col('bodyFat'), t))).toEqual(Array(3).fill({ ok: true, raw: 0.214 }));
    expect(typed(col('bodyFat'), '21.4', false)).toEqual({ ok: true, raw: 21.4 });
    const at = col('bodyFat').column.index;
    const older = [row({ 'BF%': 21.4 }), row({}), row({}), row({ 'BF%': 0.22 })];
    expect([1, 2, 3].map((i) => fractionAt(older, i, at))).toEqual([false, true, true]);
    expect(fractionAt([], 0, at)).toBe(true);
  });

  it("doesn't take words or numbers that can't be right, and says why", () => {
    expect(typed(col('weight'), 'eighty')).toEqual({ ok: false, why: 'Weight takes a number.' });
    expect(typed(col('weight'), '802')).toEqual({ ok: false, why: 'Weight is between 30 and 300 kg.' });
    expect(typed(col('bodyFat'), '80.2')).toEqual({ ok: false, why: 'Body fat is between 3 and 70%.' });
  });

  it('empties a cell, ticks a habit and keeps text as you wrote it', () => {
    expect(typed(col('weight'), '  ')).toEqual({ ok: true, raw: null });
    expect(typed(col('habit:Chess'), 'x')).toEqual({ ok: true, raw: 'x' });
    expect(typed(col('comments'), ' Slept badly ')).toEqual({ ok: true, raw: 'Slept badly' });
  });
});
