import { isBlank, isFraction, type Raw } from './dailyNumbers';
import { columnLetter } from './headers';
import { valueIn, type Kind } from './tables';

// Writes a table as an Excel file: headings that stay in view, filter buttons,
// and days, times and percentages as Excel's own, so you can go on working with
// them there. An .xlsx is a zip file with a few small XML files in it.

export interface FileColumn {
  label: string;
  kind: Kind;
  /** In characters. */
  width: number;
}

const enc = new TextEncoder();

// ---------- the zip ----------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
const crc32 = (data: Uint8Array) => { let c = 0xffffffff; for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

async function deflated(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | undefined> {
  // Older phones can't: the file is bigger there, and just as good.
  if (typeof CompressionStream === 'undefined') return undefined;
  try {
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  } catch {
    return undefined;
  }
}

/** Numbers of two or four bytes, the smallest part first. */
const bytes = (...parts: [n: number, size: 2 | 4][]) => {
  const out: number[] = [];
  for (const [n, size] of parts) for (let i = 0; i < size; i++) out.push((n >>> (8 * i)) & 0xff);
  return Uint8Array.from(out);
};

async function zip(files: [name: string, text: string][]): Promise<Blob> {
  const body: BlobPart[] = [];
  const list: BlobPart[] = [];
  let at = 0;
  let listed = 0;
  for (const [name, text] of files) {
    const plain = enc.encode(text);
    const small = await deflated(plain);
    const data = small ?? plain;
    const title = enc.encode(name);
    // Version, names in UTF-8, how it's packed, no time (1 January 1980), then the check and the sizes.
    const about = bytes([20, 2], [0x0800, 2], [small ? 8 : 0, 2], [0, 2], [0x21, 2], [crc32(plain), 4], [data.length, 4], [plain.length, 4], [title.length, 2], [0, 2]);
    body.push(bytes([0x04034b50, 4]), about, title, data);
    list.push(bytes([0x02014b50, 4], [20, 2]), about, bytes([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), title);
    at += 4 + about.length + title.length + data.length;
    listed += 6 + about.length + 14 + title.length;
  }
  const end = bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [listed, 4], [at, 4], [0, 2]);
  return new Blob([...body, ...list, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- the sheet ----------

const xml = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Which style of `STYLES` a kind of column has. */
const STYLE: Partial<Record<Kind, number>> = { date: 1, datetime: 2, time: 3, percent: 4 };
/** 14 and 22 are Excel's own day, and day with time, in the order your computer has them. */
const STYLES = `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${[14, 22, 164, 10].map((n) => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const HEADING = 5;

function cell(ref: string, kind: Kind, v: Raw): string {
  if (isBlank(v)) return '';
  const n = kind === 'percent' && typeof v === 'number' ? (isFraction(v) ? v : v / 100) : kind === 'text' || kind === 'tick' ? (typeof v === 'number' ? v : null) : valueIn({ kind }, v);
  if (n != null) return `<c r="${ref}"${STYLE[kind] ? ` s="${STYLE[kind]}"` : ''}><v>${n}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v).slice(0, 32_767))}</t></is></c>`;
}

/** A name that Excel takes for a sheet. */
const sheetName = (s: string) => s.replace(/[[\]:*?/\\\s]+/g, ' ').replace(/^['\s]+|['\s]+$/g, '').slice(0, 31).trim() || 'Data';

export function toXlsx(title: string, columns: FileColumn[], rows: Raw[][]): Promise<Blob> {
  const last = columnLetter(Math.max(0, columns.length - 1));
  const all = `A1:${last}${rows.length + 1}`;
  const name = sheetName(title);
  const heads = columns.map((c, i) => `<c r="${columnLetter(i)}1" s="${HEADING}" t="inlineStr"><is><t xml:space="preserve">${xml(c.label)}</t></is></c>`).join('');
  const letters = columns.map((_, i) => columnLetter(i));
  const body = rows.map((r, n) => `<row r="${n + 2}">${columns.map((c, i) => cell(`${letters[i]}${n + 2}`, c.kind, r[i] ?? null)).join('')}</row>`).join('');
  const sheet = `${HEAD}<worksheet xmlns="${NS}"><dimension ref="${all}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.min(60, Math.round(c.width)))}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${heads}</row>${body}</sheetData><autoFilter ref="${all}"/></worksheet>`;
  const filtered = `'${xml(name.replace(/'/g, "''"))}'!$A$1:$${last}$${rows.length + 1}`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${xml(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${filtered}</definedName></definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', sheet],
  ]);
}

/** Hands a file to the person: as a download, or to the share sheet on an iPhone or iPad, where a download has nowhere to go. */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if ('standalone' in navigator && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch((e: unknown) => { if ((e as Error).name !== 'AbortError') throw e; });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
