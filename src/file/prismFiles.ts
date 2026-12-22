// Prism project files (0.16): read the data tables of .prism (Prism 10 and later) and .pzfx files,
// and write Graph stat data tables as .pzfx. Analyses and graphs are not read or written: their
// layout is not published, and Graph stat re-creates analyses itself.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { DataSet, DataTable, Project, YFormat } from '../model/types';
import { newId } from '../model/ids';
import { parseDelimited } from './importData';
import { allText, escapeXml, find, kid, kids, parseXml, type XNode } from './xml';

export interface PrismImport {
  tables: DataTable[];
  infos: { name: string; notes: string; constants: { name: string; value: string }[] }[];
  /** Result tables Prism saved with the file, as text (read only). */
  results: DataTable[];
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

/** A read-only text table (Prism's own results) as a multiple variables table of text columns. */
function textTable(name: string, cols: { title: string; cells: string[] }[]): DataTable {
  const rows = Math.max(0, ...cols.map((c) => c.cells.length));
  const t = blankTable(name, 'multivar', 'raw', rows);
  t.dataSets = cols.map((c) => {
    const ds = emptySet(c.title, 1, rows);
    ds.text = Array.from({ length: rows }, (_, r) => (c.cells[r] ?? '').trim() || null);
    return ds;
  });
  return t;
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
  const out: PrismImport = { tables: [], infos: [], results: [], skipped: [] };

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
    if (kind === 'view' || isResult) {
      // Text: row titles first, then each data set one column wide.
      let c = 0;
      const cols: { title: string; cells: string[] }[] = [];
      if (rtSet) cols.push({ title: '', cells: grid.map((r) => r[c] ?? '') }), c++;
      for (const { s } of sets) cols.push({ title: s?.title ?? '', cells: grid.map((r) => r[c] ?? '') }), c++;
      while (c < (grid[0]?.length ?? 0)) cols.push({ title: '', cells: grid.map((r) => r[c] ?? '') }), c++;
      out.results.push(textTable(`Prism results – ${title}`, cols));
      return;
    }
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
  // Result tables, in the order of the analyses.
  for (const aid of doc.sheets?.analyses ?? []) {
    const names = Object.keys(files).filter((p) => p.startsWith(`analyses/${aid}/result_sheets/`));
    const views = names.map((p) => json<{ dataSheet?: string; viewIdx?: number }>(p)).filter((v): v is { dataSheet: string; viewIdx?: number } => !!v?.dataSheet);
    views.sort((a, b) => (a.viewIdx ?? 0) - (b.viewIdx ?? 0));
    for (const v of views) readSheet(v.dataSheet, true);
  }
  for (const uid of doc.sheets?.info ?? []) {
    const s = json<{ title?: string; notesText?: string; experimentDate?: string; constants?: { name?: { string?: string }; value?: { string?: string } }[] }>(`info/${uid}/sheet.json`);
    if (!s) continue;
    out.infos.push({
      name: s.title ?? 'Project info',
      notes: s.notesText ?? '',
      constants: (s.constants ?? []).map((k) => ({ name: k.name?.string ?? '', value: k.value?.string ?? '' })).filter((k) => k.name || k.value),
    });
  }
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
const Y_PZFX: Record<YFormat, string> = { raw: 'replicates', meanSDN: 'SDN', meanSEMN: 'SEN', meanCVN: 'CVN', meanSD: 'SD', meanSEM: 'SE', meanCV: 'CV', meanErr: 'low-high', meanLimits: 'upper-lower-limits' };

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
  const out: PrismImport = { tables: [], infos: [], results: [], skipped: [] };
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
  for (const info of kids(top, 'Info')) {
    out.infos.push({
      name: allText(kid(info, 'Title') ?? { name: '', attrs: {}, children: [], text: '' }).trim() || 'Project info',
      notes: allText(kid(info, 'Notes') ?? { name: '', attrs: {}, children: [], text: '' }).trim(),
      constants: kids(info, 'Constant').map((c) => ({
        name: allText(kid(c, 'Name') ?? { name: '', attrs: {}, children: [], text: '' }).trim(),
        value: allText(kid(c, 'Value') ?? { name: '', attrs: {}, children: [], text: '' }).trim(),
      })),
    });
  }
  return out;
}

const PZFX_TYPE: Partial<Record<Kind, string>> = { column: 'OneWay', xy: 'XY', grouped: 'TwoWay', survival: 'Survival', contingency: 'Contingency', parts: 'OneWay' };

/** Tables that can be saved in a .pzfx file. */
export const pzfxWritable = (t: DataTable) => !!PZFX_TYPE[t.kind];

const fmtNum = (v: number | null) => (v === null || !Number.isFinite(v) ? '' : String(v));

export function writePzfx(project: Project, version: string): { xml: string; written: number; skipped: string[] } {
  const L: string[] = [];
  const skipped: string[] = [];
  const tables = project.order.map((id) => project.tables[id]).filter((t): t is DataTable => !!t);
  const ok = tables.filter((t) => {
    if (pzfxWritable(t)) return true;
    skipped.push(t.name);
    return false;
  });
  const infos = Object.values(project.infos ?? {});
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<GraphPadPrismFile xmlns="http://graphpad.com/prism/Prism.htm" PrismXMLVersion="5.00">');
  L.push(`<Created><OriginalVersion CreatedByProgram="Graph stat" CreatedByVersion="${escapeXml(version)}" Login="" DateTime="${new Date().toISOString().slice(0, 19)}"/></Created>`);
  if (infos.length) {
    L.push('<InfoSequence>' + infos.map((_, i) => `<Ref ID="Info${i}"${i ? '' : ' Selected="1"'}/>`).join('') + '</InfoSequence>');
    infos.forEach((info, i) => {
      L.push(`<Info ID="Info${i}"><Title>${escapeXml(info.name)}</Title><Notes>${escapeXml(info.notes ?? '')}</Notes>`);
      for (const c of info.constants ?? []) L.push(`<Constant><Name>${escapeXml(c.name)}</Name><Value>${escapeXml(c.value)}</Value></Constant>`);
      L.push('</Info>');
    });
  }
  L.push('<TableSequence>' + ok.map((_, i) => `<Ref ID="Table${i}"${i ? '' : ' Selected="1"'}/>`).join('') + '</TableSequence>');
  ok.forEach((t, i) => {
    const hasX = t.kind === 'xy' || t.kind === 'survival';
    const yf = t.kind === 'column' || t.kind === 'xy' || t.kind === 'grouped' ? t.yFormat : 'raw';
    const reps = yf === 'raw' ? Math.max(1, ...t.dataSets.map((d) => d.sub.length)) : 1;
    L.push(
      `<Table ID="Table${i}" XFormat="${hasX ? 'numbers' : 'none'}" YFormat="${Y_PZFX[yf]}"${yf === 'raw' ? ` Replicates="${reps}"` : ''} TableType="${PZFX_TYPE[t.kind]}" EVFormat="AsteriskAfterNumber">`,
    );
    L.push(`<Title>${escapeXml(t.name)}</Title>`);
    const rows = t.rowCount;
    const col = (vals: string[], ex?: Set<number>) => '<Subcolumn>' + vals.map((v, r) => `<d${ex?.has(r) ? ' Excluded="1"' : ''}>${escapeXml(v)}</d>`).join('') + '</Subcolumn>';
    if (t.rowTitles.some((r) => r)) L.push(`<RowTitlesColumn Width="81">${col(Array.from({ length: rows }, (_, r) => t.rowTitles[r] ?? ''))}</RowTitlesColumn>`);
    if (hasX) {
      const xs = col(Array.from({ length: rows }, (_, r) => fmtNum(t.x?.[r] ?? null)));
      const xe = t.xErr ? col(Array.from({ length: rows }, (_, r) => fmtNum(t.xErr?.[r] ?? null))) : '';
      L.push(`<XColumn Width="81" Subcolumns="${t.xErr ? 2 : 1}" Decimals="2"><Title>${escapeXml(t.xTitle ?? 'X')}</Title>${xs}${xe}</XColumn>`);
    }
    for (const ds of t.dataSets) {
      const subs = ds.sub.map((s, k) => {
        const ex = new Set(ds.excluded.filter((e) => e.startsWith(`${k}:`)).map((e) => Number(e.split(':')[1])));
        return col(Array.from({ length: rows }, (_, r) => fmtNum(s[r] ?? null)), ex);
      });
      L.push(`<YColumn Width="81" Decimals="2" Subcolumns="${ds.sub.length}"><Title>${escapeXml(ds.title)}</Title>${subs.join('')}</YColumn>`);
    }
    L.push('</Table>');
  });
  L.push('</GraphPadPrismFile>');
  return { xml: L.join('\n'), written: ok.length, skipped };
}

// ---------------- .prism writer (0.18, experimental) ----------------
// Writes the data tables and info sheets in the Prism 10 layout seen in real files: document.json,
// data/sheets/<id>/sheet.json, data/sets/<id>.json, data/tables/<uid>/data.csv + content.json, and
// info/<id>/sheet.json. Analyses and graphs are not written; Prism re-creates nothing from them.

const PRISM_FORMAT: Record<Kind, string> = {
  column: 'column',
  xy: 'xy',
  grouped: 'grouped',
  contingency: 'contingency',
  survival: 'survival',
  parts: 'parts_of_whole',
  nested: 'nested',
  multivar: 'multiple_variables',
};
const PRISM_DATA_FORMAT: Record<YFormat, string> = {
  raw: 'y_replicates',
  meanSDN: 'y_mean_sd_n',
  meanSEMN: 'y_mean_sem_n',
  meanCVN: 'y_mean_cv_n',
  meanSD: 'y_mean_sd',
  meanSEM: 'y_mean_sem',
  meanCV: 'y_mean_cv',
  meanErr: 'y_mean_low_high',
  meanLimits: 'y_mean_upper_lower_limits',
};

const upperId = () => newId().toUpperCase();
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const pj = (o: unknown) => strToU8(JSON.stringify(o, null, '\t'));

/** Where a column's values are (first and last filled row), or -1 when it is empty, as Prism records it. */
function span(cells: string[]): { firstRow: number; lastRow: number } {
  let firstRow = -1;
  let lastRow = -1;
  cells.forEach((c, r) => {
    if (c !== '') {
      if (firstRow < 0) firstRow = r;
      lastRow = r;
    }
  });
  return { firstRow, lastRow };
}

function driver(cols: string[][], text: boolean) {
  const all = cols.map(span);
  const filled = all.filter((s) => s.firstRow >= 0);
  return {
    '@class': 'DriverReplicate',
    valueType: text ? 'string' : 'real',
    commonAttributes: ['NUMERIC'],
    decimalsLength: 15,
    significantDigitsCount: 7,
    lastRow: filled.length ? Math.max(...filled.map((s) => s.lastRow)) : -1,
    firstRow: filled.length ? Math.min(...filled.map((s) => s.firstRow)) : -1,
  };
}

/**
 * The value layout of one data set. Prism 10 and 11 write a single column as format "y_single" with a
 * "replicates" list, and several subcolumns (replicates, or mean/SD/N) with "replicate ranges".
 * Writing a single column the second way makes Prism show an empty table (found by Amar, 0.20).
 */
function setLayout(format: string, cols: string[][], text: boolean): Record<string, unknown> {
  if (cols.length <= 1) return { format: format === 'y_replicates' ? 'y_single' : format, replicates: [driver(cols, text)] };
  return { format, 'replicate ranges': [{ range: `0~${cols.length - 1}`, replicate: driver(cols, text) }] };
}

/** A random 32-hex-digit token, the shape of the data.dt file Prism keeps beside each table. */
function dtToken(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** The project's data tables and info sheets as a Prism 10 .prism file (zip). */
export function writePrism(project: Project, version: string): { bytes: Uint8Array; written: number } {
  const files: Zippable = {};
  const dataIds: string[] = [];
  const infoIds: string[] = [];
  const titles: Record<string, { title: string }> = {};
  const tables = project.order.map((id) => project.tables[id]).filter((t): t is DataTable => !!t);
  let fen = 1;
  for (const t of tables) {
    const sheetId = upperId();
    const tableUid = upperId();
    const rows = t.rowCount;
    const cols: string[][] = []; // each column of the CSV, row by row
    const setIds: string[] = [];
    let rtId: string | undefined;
    let xId: string | undefined;
    const set = (id: string, body: Record<string, unknown>) => (files[`data/sets/${id}.json`] = pj({ '@class': 'DataSet', $id: 'sheets/data_sheet/data_table/data_set.schema.json', uid: id, fenID: fen++, ...body }));
    if (t.rowTitles.some((r) => r)) {
      rtId = upperId();
      const c = Array.from({ length: rows }, (_, r) => t.rowTitles[r] ?? '');
      set(rtId, { format: 'text', attributes: ['DS_ATTR_RT'], replicates: [driver([c], true)] });
      cols.push(c);
    }
    const xy = t.kind === 'xy' || t.kind === 'survival';
    if (xy) {
      // X error bars are not written: Prism's layout for them is not known yet.
      xId = upperId();
      const c = Array.from({ length: rows }, (_, r) => fmtNum(t.x?.[r] ?? null));
      const L = setLayout('y_single', [c], false);
      set(xId, { format: L.format, title: t.xTitle ?? 'X', attributes: ['DS_ATTR_X'], ...L });
      cols.push(c);
    }
    const yFormat = t.kind === 'column' || t.kind === 'xy' || t.kind === 'grouped' ? t.yFormat : 'raw';
    let reps = 1;
    for (const ds of t.dataSets) {
      const id = upperId();
      setIds.push(id);
      const w = Math.max(1, ds.sub.length);
      reps = Math.max(reps, w);
      const text = !!ds.text?.some((v) => v);
      const dsCols = Array.from({ length: w }, (_, k) => Array.from({ length: rows }, (_, r) => (k === 0 && ds.text?.[r] ? ds.text[r]! : fmtNum(ds.sub[k]?.[r] ?? null))));
      const L = setLayout(PRISM_DATA_FORMAT[yFormat], dsCols, text);
      set(id, { format: L.format, title: ds.title, attributes: ['DS_ATTR_Y'], ...L });
      cols.push(...dsCols);
    }
    const single = yFormat === 'raw' && reps === 1;
    const csv = Array.from({ length: rows }, (_, r) => cols.map((c) => csvCell(c[r])).join(',')).join('\n') + (rows ? '\n' : '');
    files[`data/tables/${tableUid}/data.csv`] = strToU8(csv);
    files[`data/tables/${tableUid}/content.json`] = strToU8(JSON.stringify({ $id: 'sheets/data_sheet/data_table/data_table_storage.schema.json', numberOfColumns: cols.length, numberOfRows: rows, version: 1 }, null, 4));
    files[`data/sheets/${sheetId}/sheet.json`] = pj({
      '@class': 'DataSheet',
      $id: 'sheets/data_sheet/data_sheet.schema.json',
      uid: sheetId,
      fenID: fen++,
      title: t.name,
      isCustomTitle: true,
      table: {
        '@class': xy ? 'XYDataTable' : 'DataTable',
        $id: 'sheets/data_sheet/data_table/data_table.schema.json',
        uid: tableUid,
        format: PRISM_FORMAT[t.kind],
        dataFormat: single ? 'y_single' : PRISM_DATA_FORMAT[yFormat],
        ...(single ? {} : { replicatesCount: reps }),
        ...(rtId ? { rowTitlesDataSet: rtId } : {}),
        dataSets: setIds,
        ...(xId ? { xDataSetFormat: 'y_single', xDataSet: xId } : {}),
      },
      font: { family: 'Arial', size: 10.0 },
      maxDataSets: 2048,
      maxRow: 500000,
    });
    files[`data/tables/${tableUid}/data.dt`] = strToU8(dtToken());
    dataIds.push(sheetId);
    titles[sheetId] = { title: t.name };
  }
  for (const info of Object.values(project.infos ?? {})) {
    const id = upperId();
    const str = (s: string) => ({ string: s, version: 1 });
    files[`info/${id}/sheet.json`] = pj({
      '@class': 'InfoSheet',
      $id: 'sheets/info_sheet/info_sheet.schema.json',
      uid: id,
      fenID: fen++,
      title: info.name,
      notesText: info.notes ?? '',
      constants: (info.constants ?? []).map((c) => ({ name: str(c.name), value: str(c.value) })),
    });
    infoIds.push(id);
    titles[id] = { title: info.name };
  }
  const now = new Date().toISOString().slice(0, 19) + 'Z';
  const by = { name: 'Graph stat', user: '', version, platform: 'Graph stat' };
  files['document.json'] = pj({
    '@class': 'Document',
    $id: 'document.schema.json',
    creationDate: now,
    modificationDate: now,
    createdBy: by,
    modifiedBy: by,
    formatVersion: '1-4-1',
    minFormatVersion: '1-2-0',
    minPrismVersion: '10.1.0',
    sheets: { graphs: [], analyses: [], info: infoIds, data: dataIds },
    uiSettings: { currentSheetType: 'Data', viewMode: 'sheet', nextDataSheetNumber: dataIds.length + 1, currentSheets: dataIds.length ? { data: dataIds[0] } : {} },
    sheetAttributesMap: titles,
  });
  return { bytes: zipSync(files, { level: 6 }), written: dataIds.length };
}
