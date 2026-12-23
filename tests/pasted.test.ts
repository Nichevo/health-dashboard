import { describe, expect, it } from 'vitest';
import { parseBlock, pastedDate } from '../src/data/pasted';

describe('blocks copied from a spreadsheet', () => {
  it('splits rows and cells, and leaves off the last line end', () => {
    expect(parseBlock('80.2\t21.4%\r\n80.4\t\r\n')).toEqual([['80.2', '21.4%'], ['80.4', '']]);
    expect(parseBlock('80.2')).toEqual([['80.2']]);
  });

  it('keeps a cell with line breaks, tabs or quotes in one piece', () => {
    expect(parseBlock('a\t"one\ntwo\t""three"""\tb')).toEqual([['a', 'one two\t"three"', 'b']]);
  });
});

describe('dates in a pasted first column', () => {
  const at = (t: string) => pastedDate(t, '2026-12-24');
  it('reads the ways a sheet shows a day, day before month', () => {
    expect(['2026-12-17', '17/12/2026', '17/12/26', 'Thu 17 Dec 2026', 'Thursday, 17 December 2026', '17-Dec-26'].map(at)).toEqual(Array(6).fill('2026-12-17'));
  });

  it('takes a day without a year as the last one there was', () => {
    expect([at('Thu 17 Dec'), at('28 Dec')]).toEqual(['2026-12-17', '2025-12-28']);
  });

  it("isn't fooled by numbers or days that don't exist", () => {
    expect(['80.2', '31/02/2026', '12/17/2026', 'Dec', ''].map(at)).toEqual([null, null, null, null, null]);
  });
});
