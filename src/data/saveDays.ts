import { columnLetter } from './headers';
import { batchGet, batchUpdateValues, ensureColumns, sheetTitles } from './source';
import { ensureTab, type Model } from './store';
import type { TabWrite } from './dayTab';
import { tab } from '../google/sheets';

/** Saves days to a tab the app fills by itself, making the tab first when it isn't there. `plan` gets the rows as they are now. */
export async function saveDays(sheetId: string, model: Model, name: string, plan: (rows: unknown[][]) => TabWrite | null): Promise<void> {
  const there = model.snapshot.tabs.includes(name) || (await sheetTitles(sheetId)).includes(name);
  // As it is now: another device may have brought days in since this one last looked.
  const rows = there ? (await batchGet(sheetId, [`${tab(name)}!A1:ZZ`]))[0]?.values ?? [] : [];
  const w = plan(rows);
  if (!w) return;
  await ensureTab(sheetId, model, name, []);
  await ensureColumns(sheetId, name, w.columns, w.rows);
  await batchUpdateValues(sheetId, [
    ...(w.header ? [{ range: `${tab(name)}!A1:${columnLetter(w.columns - 1)}1`, values: [w.header] }] : []),
    ...(w.values.length ? [{ range: `${tab(name)}!A${w.from}:${columnLetter(w.columns - 1)}${w.from + w.values.length - 1}`, values: w.values }] : []),
  ]);
}
