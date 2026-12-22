// Import only: read the data tables of .prism and .pzfx files. Nothing else is read (no
// analyses, results, graphs or info sheets), and Graph stat never writes these formats.
import { strFromU8, unzipSync } from 'fflate';
import type { DataSet, DataTable, YFormat } from '../model/types';
import { newId } from '../model/ids';
import { parseDelimited } from './importData';
import { allText, find, kid, kids, parseXml, type XNode } from './xml';

export interface PrismImport {
  tables: DataTable[];
  /** Result tables Prism saved with the file, as text (read only). */
  /** What could not be read, in words. */
  skipped: string[];
}

type Kind = DataTable['kind'];

function kindFromPrism(fmt: string): Kind | 'view' | null {
  const f = fmt.toLowerCase().replace(/[^a-z]/g, '');
  if (f === 'view') return 'view';
  if (f.includes('part')) return 'parts';
  if (f.includes('multi')) return 'multivar';
  if (f.includes('nest')) return 'nested';
  if (f.includes('surv')) return 'survival';
  if (f.includes('conting')) return 'contingency';
  if (f === 'xy' || f.startsWith('xy')) return 'xy';
  if (f.includes('group') || f === 'twoway') return 'grouped';
  if (f.includes('column') || f === 'oneway') return 'column';
  return null;
}

function yFormatFrom(fmt: string | undefined): YFormat {
  const f = (fmt ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!f || f.includes('replicate') || f.includes('single') || f === 'text') return 'raw';
  const n = f.endsWith('n');
  if (f.includes('cv')) return n ? 'meanCVN' : 'meanCV';
  if (f.includes('sem') || /se(n)?$/.test(f) || f.includes('stderr')) return n ? 'meanSEMN' : 'meanSEM';
  if (f.includes('sd')) return n ? 'meanSDN' : 'meanSD';
  if (f.includes('limit') || f.includes('upperlower')) return 'meanLimits';
  if (f.includes('lowhigh') || f.includes('error') || f.includes('plusminus')) return 'meanErr';
  return 'raw';
}

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  let t = s.trim().replace(/\*$/, '').replace(/\s/g, '');
  if (t === '') return null;
  // Prism saves numbers as typed, so a comma decimal ("3,5") stays one.
  if (/^[-+]?\d*,\d+(e[-+]?\d+)?$/i.test(t)) t = t.replace(',', '.');
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

function emptySet(title: string, subs: number, rows: number): DataSet {
  return { id: newId(), title, sub: Array.from({ length: Math.max(1, subs) }, () => Array<number | null>(rows).fill(null)), excluded: [] };
}

function blankTable(name: string, kind: Kind, yFormat: YFormat, rows: number): DataTable {
  return { id: newId(), name, kind, yFormat, rowCount: rows, rowTitles: Array(rows).fill(null), dataSets: [] };
}

// ---------------- .prism (a zip of JSON and CSV files) ----------------

interface PSet {
  title?: string;
  format?: string;
  attributes?: string[];
  'replicate ranges'?: { range: string }[];
  replicates?: unknown[];
}

function setWidth(s: PSet | undefined, fallback: number): number {
  if (!s) return fallback;
  const ranges = s['replicate ranges'];
  if (Array.isArray(ranges) && ranges.length) {
    let w = 0;
    for (const r of ranges) {
      const m = /(\d+)\s*~\s*(\d+)/.exec(r.range ?? '');
      if (m) w = Math.max(w, Number(m[2]) + 1);
      else if (/^\d+$/.test(String(r.range ?? '').trim())) w = Math.max(w, Number(r.range) + 1);
    }
    if (w) return w;
  }
  if (Array.isArray(s.replicates) && s.replicates.length) return s.replicates.length;
  return fallback;
}

export function readPrism(bytes: Uint8Array): PrismImport {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.endsWith('.json') || f.name.endsWith('.csv') });
  } catch {
    throw new Error('This .prism file could not be opened. It may be damaged, or from a Prism version that stores files differently.');
  }
  const json = <T,>(p: string): T | undefined => {
    const b = files[p];
    if (!b) return undefined;
    try {
      return JSON.parse(strFromU8(b)) as T;
    } catch {
      return undefined;
    }
  };
  const doc = json<{ sheets?: { data?: string[]; info?: string[]; analyses?: string[] } }>('document.json');
  if (!doc) throw new Error('This file has no document.json, so it is not a Prism 10 .prism file.');
  const out: PrismImport = { tables: [], skipped: [] };

  interface Sheet {
    title?: string;
    table?: { uid?: string; format?: string; dataFormat?: string; replicatesCount?: number; dataSets?: string[]; rowTitlesDataSet?: string; xDataSet?: string; xDataSets?: string[] } & Record<string, unknown>;
  }
  const readSheet = (uid: string, isResult: boolean) => {
    const sh = json<Sheet>(`data/sheets/${uid}/sheet.json`);
    const t = sh?.table;
    if (!sh || !t?.uid) return;
    const title = (sh.title ?? 'Data').trim() || 'Data';
    const kind = kindFromPrism(t.format ?? '');
    const csv = files[`data/tables/${t.uid}/data.csv`];
    const content = json<{ numberOfColumns?: number; numberOfRows?: number }>(`data/tables/${t.uid}/content.json`);
    if (!csv) {
      // Prism leaves out the stored values of empty tables and of results it has not shown yet.
      if (!isResult && (content?.numberOfRows ?? 0) > 0) out.skipped.push(`${title}: no values were stored`);
      if (!isResult && kind && kind !== 'view' && !(content?.numberOfRows ?? 0)) return; // an empty table: leave it out
      return;
    }
    const grid = parseDelimited(strFromU8(csv), ',');
    const sets = (t.dataSets ?? []).map((id) => ({ id, s: json<PSet>(`data/sets/${id}.json`) }));
    const rtSet = t.rowTitlesDataSet;
    if (kind === 'view' || isResult) return; // results are made again in Graph stat
    if (!kind) {
      out.skipped.push(`${title}: Prism table type "${t.format}" is not supported`);
      return;
    }
    const yFormat = kind === 'grouped' || kind === 'column' || kind === 'xy' ? yFormatFrom(t.dataFormat) : 'raw';
    const reps = yFormat === 'raw' ? Math.max(1, Number(t.replicatesCount) || 1) : yFormat.endsWith('N') || yFormat === 'meanErr' || yFormat === 'meanLimits' ? 3 : 2;
    // X columns: a named X data set, or data sets marked as X.
    const xIds = new Set<string>([...(t.xDataSet ? [t.xDataSet] : []), ...(t.xDataSets ?? []), ...sets.filter((x) => x.s?.attributes?.includes('DS_ATTR_X')).map((x) => x.id)]);
    const ySets = sets.filter((x) => !xIds.has(x.id));
    const xSets = [...xIds].map((id) => ({ id, s: json<PSet>(`data/sets/${id}.json`) }));
    const rows = grid.length;
    const width = grid[0]?.length ?? 0;
    const yWidth = (s: PSet | undefined) => setWidth(s, kind === 'column' && yFormat === 'raw' ? 1 : reps);
    const need = (rtSet ? 1 : 0) + xSets.reduce((a, x) => a + setWidth(x.s, 1), 0) + ySets.reduce((a, x) => a + yWidth(x.s), 0);
    if (content?.numberOfColumns && need !== content.numberOfColumns && need !== width) {
      out.skipped.push(`${title}: the columns did not match the table layout (${need} expected, ${content.numberOfColumns} stored)`);
      return;
    }
    const table = blankTable(title, kind, yFormat, rows);
    let c = 0;
    if (rtSet) {
      table.rowTitles = grid.map((r) => (r[c] ?? '').trim() || null);
      c++;
    }
    if (xSets.length) {
      const w = setWidth(xSets[0].s, 1);
      table.x = grid.map((r) => num(r[c]));
      table.xTitle = xSets[0].s?.title ?? 'X';
      if (w > 1) table.xErr = grid.map((r) => num(r[c + 1]));
      c += xSets.reduce((a, x) => a + setWidth(x.s, 1), 0);
    } else if (kind === 'xy' || kind === 'survival') {
      table.x = Array(rows).fill(null);
      table.xTitle = 'X';
    }
    let subMax = 1;
    for (const { s } of ySets) {
      const w = yWidth(s);
      const ds = emptySet(s?.title ?? `Data set ${table.dataSets.length + 1}`, w, rows);
      for (let k = 0; k < w; k++)
        for (let r = 0; r < rows; r++) {
          const cell = grid[r][c + k] ?? '';
          ds.sub[k][r] = num(cell);
          if (kind === 'multivar' && k === 0 && ds.sub[k][r] === null && cell.trim()) (ds.text ??= Array(rows).fill(null))[r] = cell.trim();
          if (/\*\s*$/.test(cell) && ds.sub[k][r] !== null) ds.excluded.push(`${k}:${r}`);
        }
      c += w;
      // Prism keeps an empty, untitled column after the last data set; leave it out.
      if (!s?.title && ds.sub.every((col) => col.every((v) => v === null))) continue;
      subMax = Math.max(subMax, w);
      table.dataSets.push(ds);
    }
    if (yFormat === 'raw' && (kind === 'grouped' || kind === 'xy')) table.replicates = subMax;
    out.tables.push(table);
  };

  for (const uid of doc.sheets?.data ?? []) readSheet(uid, false);
  return out;
}

// ---------------- .pzfx (XML) ----------------

const PZFX_Y: Record<string, YFormat> = {
  replicates: 'raw',
  sdn: 'meanSDN',
  sen: 'meanSEMN',
  cvn: 'meanCVN',
  sd: 'meanSD',
  se: 'meanSEM',
  cv: 'meanCV',
  'low-high': 'meanErr',
  'upper-lower-limits': 'meanLimits',
};

function cells(sub: XNode | undefined): { v: string; excluded: boolean }[] {
  return kids(sub, 'd').map((d) => ({ v: allText(d).trim(), excluded: d.attrs.Excluded === '1' }));
}

/** Decode a .pzfx file's bytes: UTF-8 (Prism's default), UTF-16 with a byte order mark, or the encoding its XML header names. */
export function decodePzfx(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes[0] === 0x3c && bytes[1] === 0x00) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0x00 && bytes[1] === 0x3c) return new TextDecoder('utf-16be').decode(bytes);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const enc = /encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]?.toLowerCase();
  if (enc && enc !== 'utf-8' && enc !== 'utf8') {
    try {
      return new TextDecoder(enc).decode(bytes);
    } catch {
      /* unknown label: fall through to UTF-8 */
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export const readPzfxBytes = (bytes: Uint8Array) => readPzfx(decodePzfx(bytes));

export function readPzfx(text: string): PrismImport {
  const root = parseXml(text);
  const top = find(root, 'GraphPadPrismFile');
  if (!top) throw new Error('This is not a Prism .pzfx file (no GraphPadPrismFile element was found).');
  const out: PrismImport = { tables: [], skipped: [] };
  const byId = new Map<string, XNode>();
  for (const t of [...kids(top, 'Table'), ...kids(top, 'HugeTable')]) byId.set(t.attrs.ID, t);
  const seq = kids(kid(top, 'TableSequence'), 'Ref').map((r) => r.attrs.ID);
  const order = seq.length ? seq.map((id) => byId.get(id)).filter((t): t is XNode => !!t) : [...byId.values()];
  for (const t of order) {
    const title = allText(kid(t, 'Title') ?? { name: '', attrs: {}, children: [], text: '' }).trim() || 'Data';
    const tt = t.attrs.TableType ?? 'OneWay';
    const k0 = kindFromPrism(tt);
    const kind: Kind = k0 && k0 !== 'view' ? k0 : t.attrs.XFormat && t.attrs.XFormat !== 'none' ? 'xy' : 'column';
    const yFormat = kind === 'column' || kind === 'xy' || kind === 'grouped' ? PZFX_Y[(t.attrs.YFormat ?? 'replicates').toLowerCase()] ?? 'raw' : 'raw';
    const yCols = [...kids(t, 'YColumn'), ...kids(t, 'YAdvancedColumn')];
    if (!yCols.length) continue;
    const ys = yCols.map((c) => ({ title: allText(kid(c, 'Title') ?? { name: '', attrs: {}, children: [], text: '' }).trim(), subs: kids(c, 'Subcolumn').map(cells) }));
    const rt = cells(kid(kid(t, 'RowTitlesColumn'), 'Subcolumn'));
    const xc = kid(t, 'XColumn') ?? kid(t, 'XAdvancedColumn');
    const xs = kids(xc, 'Subcolumn').map(cells);
    const rows = Math.max(rt.length, ...xs.map((s) => s.length), ...ys.flatMap((y) => y.subs.map((s) => s.length)));
    const table = blankTable(title, kind, yFormat, rows);
    table.rowTitles = Array.from({ length: rows }, (_, r) => rt[r]?.v || null);
    if (xc || kind === 'xy' || kind === 'survival') {
      table.x = Array.from({ length: rows }, (_, r) => num(xs[0]?.[r]?.v));
      table.xTitle = allText(kid(xc, 'Title') ?? { name: '', attrs: {}, children: [], text: '' }).trim() || 'X';
      if (xs.length > 1) table.xErr = Array.from({ length: rows }, (_, r) => num(xs[1]?.[r]?.v));
    }
    let subMax = 1;
    ys.forEach((y, i) => {
      const ds = emptySet(y.title || `Data set ${i + 1}`, y.subs.length, rows);
      y.subs.forEach((s, k) =>
        s.forEach((cell, r) => {
          ds.sub[k][r] = num(cell.v);
          if (cell.excluded) ds.excluded.push(`${k}:${r}`);
        }),
      );
      subMax = Math.max(subMax, y.subs.length);
      table.dataSets.push(ds);
    });
    if (yFormat === 'raw' && (kind === 'grouped' || kind === 'xy')) table.replicates = Math.max(subMax, Number(t.attrs.Replicates) || 1);
    out.tables.push(table);
  }
  return out;
}
