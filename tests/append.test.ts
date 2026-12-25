import { afterEach, expect, it, vi } from 'vitest';
import { append } from '../src/google/sheets';
import { fakeGoogle } from './google';

vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));
afterEach(() => vi.unstubAllGlobals());

it('puts new rows under the first column when a blank row and an empty column split the table', async () => {
  // Unticking leaves a blank row, and nothing below it has a note.
  const g = fakeGoogle({ Log: [['Date', 'Name', 'Note', 'Bottle'], ['2026-01-01', 'A', '', 'x'], [], ['2026-01-02', 'B', '', 'y']] });
  const at = await append('id', "'Log'!A:D", [['2026-01-03', 'C', '', 'z']]);
  expect(at).toBe("'Log'!A5:D5");
  expect(g.tabs.Log[4].slice(1)).toEqual(['C', '', 'z']);
});
