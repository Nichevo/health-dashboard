import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enteredSoFar, noteEntered } from '../src/data/entered';
import { asStored } from '../src/data/typed';
import { isoToSerial } from '../src/data/dates';
import { deviceId, deviceName } from '../src/data/device';
import { fakeGoogle } from './google';
import { keepStorage } from './world';

// Whether the app would store what is entered the way the sheet does. All made up.

vi.mock('../src/google/auth', () => ({ getToken: async () => 'token', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));
vi.mock('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, del: async () => {}, update: async () => {} }));

beforeEach(() => { keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('what a cell holds once something is entered', () => {
  it('is a number for a date, a time, a percentage or a number', () => {
    const day = isoToSerial('2026-12-24');
    for (const [typed, held] of [
      ['2026-12-24', day], ['2026-12-24 07:30', day + 7.5 / 24], ['2026-12-24 07:30:36', day + 27_036 / 86_400], ['7:30', 7.5 / 24], ['00:00', 0], ['23:59', 1439 / 1440],
      ['12', 12], ['-0.5', -0.5], ['+3', 3], ['.5', 0.5], ['5.', 5], ['1,234.5', 1234.5], ['1e3', 1000], ['25%', 0.25], [' 12 ', 12], ['0', 0],
      ['TRUE', true], ['false', false], [12.5, 12.5], [true, true],
    ] as const) expect([typed, asStored(typed)]).toEqual([typed, held]);
  });

  it('is text for everything else, just as it was typed', () => {
    for (const typed of ['', ' ', 'x', 'Tea, no milk', '2026-02-30', '24:00', '7:3', '12:60', '1,23', '12 kg', '%', 'e5', '-', '.', '10/12', '2026-12-24T07:30', '- 5', '5 %']) expect([typed, asStored(typed)]).toEqual([typed, typed]);
    // An apostrophe keeps it as text, and doesn't show.
    expect([asStored("'0042"), asStored("'=1+1"), asStored(null), asStored(undefined)]).toEqual(['0042', '=1+1', '', '']);
  });
});

describe('holding it against the sheet', () => {
  it('counts the cells, and keeps the last ones that are different', () => {
    noteEntered("'Log'!A5:C6", [['2026-12-24', 'x', '25%'], ['10/12', null, 7]], [[isoToSerial('2026-12-24'), 'x', 0.25], [isoToSerial('2026-12-10'), 'was there', 7]]);
    // Blank cells at the end don't come back, and null left a cell as it was.
    noteEntered('Log!AA7', [['', '']], []);
    expect(enteredSoFar()).toEqual({ cells: 7, other: 1, examples: [{ cell: 'Log A6', typed: '10/12', sheet: isoToSerial('2026-12-10'), app: '10/12' }] });
    for (let i = 0; i < 7; i++) noteEntered(`'Log'!AZ${i + 10}`, [['a', 'b']], [['a', `not b ${i}`]]);
    expect(enteredSoFar()).toMatchObject({ cells: 21, other: 8 });
    expect(enteredSoFar().examples.map((e) => e.cell)).toEqual(['Log BA12', 'Log BA13', 'Log BA14', 'Log BA15', 'Log BA16']);
    // The same cell again takes the place of the last time.
    noteEntered("'It''s mine'!B2", [['10/12']], [[46_366]]);
    noteEntered("'It''s mine'!B2", [['10/11']], [[46_336]]);
    expect(enteredSoFar().examples.slice(-2).map((e) => [e.cell, e.typed])).toEqual([['Log BA16', 'b'], ["It's mine B2", '10/11']]);
  });

  it('does not mind the last digits', () => {
    noteEntered('Log!A1', [['07:20', '33.3%']], [[0.305555555555556, 0.333]]);
    expect(enteredSoFar()).toMatchObject({ cells: 2, other: 0 });
  });

  it('happens with every save', async () => {
    const tabs = { "It's mine": [['Date', 'Time', 'Note']] as unknown[][] };
    fakeGoogle(tabs);
    const { append, batchUpdateValues } = await import('../src/google/sheets');
    await batchUpdateValues('sheet', [{ range: "'It''s mine'!A2:C2", values: [['2026-12-24', '07:30', 'fine']] }, { range: "'It''s mine'!C1", values: [['Notes']] }]);
    expect(enteredSoFar()).toEqual({ cells: 4, other: 0, examples: [] });
    await append('sheet', "'It''s mine'!A:C", [['2026-12-25', '08:00', 'also fine']]);
    expect([enteredSoFar().cells, tabs["It's mine"]]).toEqual([7, [['Date', 'Time', 'Notes'], [isoToSerial('2026-12-24'), 7.5 / 24, 'fine'], [isoToSerial('2026-12-25'), 8 / 24, 'also fine']]]);
    // A line that starts further on comes back from there, so its cells can't be told apart.
    await append('sheet', "'It''s mine'!A:C", [[null, '09:00', 'hm']]);
    expect(enteredSoFar()).toMatchObject({ cells: 7, other: 0 });
  });

  it('is forgotten when you sign out', async () => {
    noteEntered('Log!A1', [['10/12']], [[46_366]]);
    const { clearCache } = await import('../src/data/store');
    await clearCache();
    expect(enteredSoFar()).toEqual({ cells: 0, other: 0, examples: [] });
  });
});

describe('which device it is', () => {
  it('is made up once', () => {
    expect(deviceId()).toMatch(/^[0-9a-f-]{36}$/);
    expect(deviceId()).toBe(deviceId());
  });

  it('has the name you would give it', () => {
    vi.stubGlobal('navigator', {});
    for (const [ua, touch, name] of [
      ['Mozilla/5.0 (Linux; Android 15; Pixel) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', 5, 'Android phone'],
      ['Mozilla/5.0 (Linux; Android 15; Tab) AppleWebKit/537.36 Chrome/131 Safari/537.36', 5, 'Android tablet'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Mobile/15E148', 5, 'iPhone'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/18 Safari/605', 5, 'iPad'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/18 Safari/605', 0, 'Mac'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 0, 'Windows'],
      ['Mozilla/5.0 (X11; CrOS x86_64) Chrome/131', 0, 'Linux'],
      ['something', 0, 'Another device'],
    ] as const) expect(deviceName(ua, touch)).toBe(`${name}, in the browser`);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(deviceName('Android Mobile', 5)).toBe('Android phone');
  });
});
