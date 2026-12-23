import { describe, expect, it } from 'vitest';
import { isoToSerial } from '../src/data/dates';
import { openTable, openXlsx } from '../src/data/readXlsx';
import { toXlsx } from '../src/data/xlsx';

// Made-up rows only. A table saved as an Excel file, and files read back in.

const D = isoToSerial('2026-03-02');
const at = (h: number, m = 0) => (h * 3600 + m * 60) / 86400;
const file = (body: BlobPart, name = 'a.csv') => new File([body], name);
const table = async (f: File) => (await openTable(f))[0].read();

/** A zip file without packing, which .xlsx files may be too. */
function zipped(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const n = (v: number, size: number) => Array.from({ length: size }, (_, i) => (v >>> (8 * i)) & 0xff);
  const body: number[] = [];
  const list: number[] = [];
  for (const [name, text] of Object.entries(files)) {
    const [title, data] = [enc.encode(name), enc.encode(text)];
    const about = [...n(20, 2), ...n(0, 2), ...n(0, 2), ...n(0, 4), ...n(0, 4), ...n(data.length, 4), ...n(data.length, 4), ...n(title.length, 2), ...n(0, 2)];
    list.push(...n(0x02014b50, 4), ...n(20, 2), ...about, ...n(0, 10), ...n(body.length, 4), ...title);
    body.push(...n(0x04034b50, 4), ...about, ...title, ...data);
  }
  const count = Object.keys(files).length;
  return Uint8Array.from([...body, ...list, ...n(0x06054b50, 4), ...n(0, 4), ...n(count, 2), ...n(count, 2), ...n(list.length, 4), ...n(body.length, 4), ...n(0, 2)]).buffer;
}
/** An Excel file with one sheet, as other programs may write it. */
const book = (rows: string, more: Record<string, string> = {}) => zipped({
  'xl/workbook.xml': '<workbook><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/one.xml"/><Relationship Id="rId2" Target="worksheets/two.xml"/></Relationships>',
  'xl/worksheets/one.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
  ...more,
});
const read = async (b: ArrayBuffer) => (await openXlsx(b))[0].read();

describe('saving as Excel', () => {
  it('comes back the same, with days, times and percentages as such', async () => {
    const blob = await toXlsx('Drinks: all?', [
      { label: 'Date', kind: 'date', width: 12 }, { label: 'Time', kind: 'time', width: 8 }, { label: 'Fat <%>', kind: 'percent', width: 8 }, { label: 'When', kind: 'datetime', width: 16 }, { label: 'Note', kind: 'text', width: 30 }, { label: 'ml', kind: 'number', width: 6 },
    ], [
      [D, at(7, 5), 0.214, D + at(21, 30), 'Tea & "milk" <hot>', 250],
      ['2026-03-03', '07:10', 21.6, null, '=1+1', 80.25],
      [null, null, null, null, 7, null],
    ]);
    const [sheet, ...more] = await openXlsx(await blob.arrayBuffer());
    expect([sheet.name, more.length]).toEqual(['Drinks all', 0]);
    expect(await sheet.read()).toEqual([
      ['Date', 'Time', 'Fat <%>', 'When', 'Note', 'ml'],
      ['2026-03-02', '07:05', '21.4%', '2026-03-02 21:30', 'Tea & "milk" <hot>', '250'],
      ['2026-03-03', '07:10', '21.6%', '', '=1+1', '80.25'],
      ['', '', '', '', '7'],
    ]);
  });
});

describe('reading an Excel file', () => {
  it('takes cells where they stand, with the words that sheets share', async () => {
    const got = await read(book('<row r="2"><c r="B2" t="s"><v>1</v></c><c r="D2" t="b"><v>1</v></c></row><row r="4"><c r="A4"><v>1.5</v></c><c r="B4" t="e"><v>#N/A</v></c><c r="C4" t="str"><f>A1</f><v>a&amp;b</v></c></row>', {
      'xl/sharedStrings.xml': '<sst><si><t>zero</t></si><si><r><t>on</t></r><r><t xml:space="preserve">e two</t></r><rPh sb="0" eb="1"><t>no</t></rPh></si></sst>',
    }));
    expect(got).toEqual([[], ['', 'one two', '', 'TRUE'], [], ['1.5', '', 'a&b']]);
  });

  it('knows a day, a time and a percentage by the format of the cell', async () => {
    const styles = '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="[$-409]d\\-mmm\\-yy;@"/><numFmt numFmtId="171" formatCode="0.0\\ &quot;days&quot;"/><numFmt numFmtId="172" formatCode="[h]:mm"/><numFmt numFmtId="173" formatCode="yyyy-mm-dd hh:mm"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="172"/><xf numFmtId="173"/><xf numFmtId="10"/></cellXfs></styleSheet>';
    const row = (v: number) => `<row r="1">${[0, 1, 2, 3, 4, 5, 6].map((s) => `<c s="${s}"><v>${v}</v></c>`).join('')}</row>`;
    expect(await read(book(row(D + 0.5), { 'xl/styles.xml': styles }))).toEqual([[`${D + 0.5}`, '2026-03-02', '2026-03-02', `${D + 0.5}`, `${D * 24 + 12}:00`, '2026-03-02 12:00', `${(D + 0.5) * 100}%`]]);
    // From an old Mac, which counts from 1904.
    const mac = book(row(D - 1462), { 'xl/styles.xml': styles, 'xl/workbook.xml': '<workbook><workbookPr date1904="1"/><sheets><sheet name="One" r:id="rId1"/></sheets></workbook>' });
    expect((await read(mac))[0].slice(1, 3)).toEqual(['2026-03-02', '2026-03-02']);
  });

  it('leaves out sheets that are hidden and formulas without an answer', async () => {
    const list = await openXlsx(book('<row r="1"><c r="A1"><f>B1</f></c><c r="B1"><v>2</v></c></row>'));
    expect(list.map((s) => s.name)).toEqual(['One']);
    expect(await list[0].read()).toEqual([['', '2']]);
  });
});

describe('opening a file', () => {
  it('reads text whatever stands between its cells', async () => {
    const want = [['Day', 'Amount, ml'], ['2026-03-02', '1,250']];
    expect(await table(file('Day,"Amount, ml"\n2026-03-02,"1,250"\n'))).toEqual(want);
    expect(await table(file('\ufeffDay;Amount, ml\r\n2026-03-02;1,250\r\n'))).toEqual(want);
    expect(await table(file('Day\tAmount, ml\n2026-03-02\t1,250'))).toEqual(want);
    expect(await table(file('sep=|\nDay|Amount, ml\n2026-03-02|1,250'))).toEqual(want);
  });

  it('reads files from older Windows programs', async () => {
    expect(await table(file(Uint8Array.from([0x43, 0x61, 0x66, 0xe9, 0x2c, 0x31])))).toEqual([['Café', '1']]);
    const utf16 = Uint8Array.from([0xff, 0xfe, ...[...'a\tb'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(await table(file(utf16))).toEqual([['a', 'b']]);
  });

  it('says what to do with a file that is something else', async () => {
    await expect(openTable(file('%PDF-1.7', 'a.pdf'))).rejects.toThrow('This is a PDF.');
    await expect(openTable(file(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]), 'a.xls'))).rejects.toThrow('old Excel file');
    await expect(openTable(file(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), 'a.png'))).rejects.toThrow("This isn't a table.");
    await expect(openTable(file(zipped({ 'word/document.xml': '<a/>' }), 'a.docx'))).rejects.toThrow("This isn't an Excel file");
    await expect(openTable(file('PK\u0003\u0004 cut off', 'a.xlsx'))).rejects.toThrow("This isn't an Excel file");
  });
});
