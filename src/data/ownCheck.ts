// Once a day each device also reads everything the app shows from your own
// database, the way it will once that leads, and holds it against what it has
// from the sheet. How that went is kept in the database, per device, and shown
// on Settings › Your own database.

import { get, set } from 'idb-keyval';
import type { DeviceCheck, DeviceFound } from '../../server/database';
import { call, sameRow, tidyRow, type Rows } from './database';
import { MOST_CELLS, MOST_PARTS, RETRY_MS, cellsOff, changedRows, comparedOn, comparisons, readRows, stretches, type Part } from './databaseSync';
import { deviceId, deviceName } from './device';
import { todayIso, type IsoDate } from './dates';
import { enteredSoFar } from './entered';
import { OWN_KEY, readOwn } from './ownRead';
import { tabCopies, type Snapshot, type TabCopy } from './snapshot';

/** Rows at the top of a tab that can have headings. */
const TOP = 10;
const topOf = (c: TabCopy): Rows => new Map(c.rows.slice(0, TOP).map((r, i) => [i + 1, tidyRow(r)]));

/** Reads everything from the database and compares. `copies` is what this device has from the sheet. */
export async function checkOwnRead(sheet: string, copies: Map<string, TabCopy>, day: IsoDate = todayIso()): Promise<DeviceCheck> {
  const kept = await get<Snapshot>(OWN_KEY).catch(() => undefined);
  const { snapshot, asked } = await readOwn(kept, (s) => set(OWN_KEY, s).catch(() => {}));
  const own = tabCopies(snapshot);
  const parts = [...copies].flatMap(([name, c]) => stretches(changedRows(c.rows, own.get(name)?.rows ?? [])).map(([from, to]): Part => ({ name, from, to })));
  let other = 0;
  const examples: DeviceFound['examples'] = [];
  for (let i = 0; i < parts.length; i += MOST_PARTS) {
    const some = parts.slice(i, i + MOST_PARTS);
    const now = await readRows(sheet, some);
    some.forEach(({ name, from, to }, k) => {
      const c = copies.get(name)!;
      const part = (row: unknown[] | undefined) => tidyRow(row?.slice(0, c.columns));
      for (let n = from; n <= to; n++) {
        const has = part(now[k]?.[n - from]);
        const theirs = part(own.get(name)?.rows[n - 1]);
        // The sheet can have changed since this device read it: only a row that is still the same there counts.
        if (sameRow(has, theirs) || !sameRow(has, part(c.rows[n - 1]))) continue;
        other++;
        if (examples.length < MOST_CELLS) examples.push(...cellsOff(topOf(c), n, has, theirs, c.columns).map((x) => ({ tab: name, ...x })));
      }
    });
  }
  const found: DeviceFound = {
    id: deviceId(), name: deviceName(), built: __BUILD_TIME__, day,
    rows: [...own.values()].reduce((sum, c) => sum + c.rows.filter((r) => r.length).length, 0),
    asked, other, examples: examples.slice(0, MOST_CELLS), entered: enteredSoFar(),
  };
  return (await call<{ device: DeviceCheck }>('device', found)).device;
}

const DAY_KEY = 'hd.ownCheck';
let running = false;

/** Once a day, after the comparison: from then on the database has everything the sheet has. */
export async function checkOwnReadIfDue(sheet: string, copies: Map<string, TabCopy>, day: IsoDate = todayIso()): Promise<void> {
  let kept: { day?: IsoDate; triedAt?: number } = {};
  try { kept = JSON.parse(localStorage.getItem(DAY_KEY) ?? '{}'); } catch { /* start again */ }
  if (running || kept.day === day || comparedOn() !== day || (kept.triedAt && Date.now() - kept.triedAt < RETRY_MS)) return;
  running = true;
  let next: typeof kept = { triedAt: Date.now() };
  try {
    await checkOwnRead(sheet, copies, day);
    next = { day };
    comparisons.dispatchEvent(new Event('end'));
  } catch { /* tried again later */ } finally {
    running = false;
    try { localStorage.setItem(DAY_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
}
