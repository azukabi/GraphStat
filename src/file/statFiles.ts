// Readers for files from other statistics programs and spreadsheets (0.16):
// SPSS .sav and .zsav, Stata .dta (versions 113 to 119), SAS transport .xpt (version 5),
// OpenDocument .ods and JSON. Each returns sheets of text cells with a header row, like the
// CSV and Excel readers. Value labels become their text; dates become YYYY-MM-DD.
import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import type { Grid } from './importData';
import { allText, kids, local, parseXml, type XNode } from './xml';

export type Sheets = { name: string; grid: Grid }[];

/** Numbers as text without float noise (0.1 stays 0.1, 1e-20 stays 1e-20). */
export function numText(v: number): string {
  if (!Number.isFinite(v)) return '';
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  return String(Number(v.toPrecision(15)));
}

function decoder(label: string | undefined): (b: Uint8Array) => string {
  let d: TextDecoder;
  try {
    d = new TextDecoder(label || 'utf-8');
  } catch {
    d = new TextDecoder('windows-1252');
  }
  return (b: Uint8Array) => {
    let end = b.length;
    while (end > 0 && (b[end - 1] === 0 || b[end - 1] === 32)) end--;
    const z = b.indexOf(0);
    if (z >= 0 && z < end) end = z;
    return d.decode(b.subarray(0, end));
  };
}

const isoDate = (ms: number) => {
  if (!Number.isFinite(ms)) return '';
  const s = new Date(ms).toISOString();
  return s.endsWith('T00:00:00.000Z') ? s.slice(0, 10) : s.slice(0, 19).replace('T', ' ');
};

// ---------------- SPSS .sav / .zsav ----------------

export function readSav(bytes: Uint8Array): Sheets {
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== '$FL2' && magic !== '$FL3') throw new Error('This is not an SPSS .sav file.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let le = true;
  const lay = dv.getInt32(64, true);
  if (lay !== 2 && lay !== 3) le = false;
  let pos = 0;
  const i32 = () => {
    const v = dv.getInt32(pos, le);
    pos += 4;
    return v;
  };
  const f64 = () => {
    const v = dv.getFloat64(pos, le);
    pos += 8;
    return v;
  };
  const raw = (n: number) => {
    const b = bytes.subarray(pos, pos + n);
    pos += n;
    return b;
  };
  pos = 72;
  const compression = i32();
  pos = 80;
  const ncases = i32();
  const bias = f64();
  pos = 176;

  interface V { name: string; width: number; label: string; missing: number[]; range?: [number, number]; fmtType: number; slot: number; slots: number }
  const vars: V[] = [];
  let slot = 0;
  const labelSets: { pairs: { raw: Uint8Array; label: Uint8Array }[]; slots: number[] }[] = [];
  let encoding = 'windows-1252';
  let longNames = '';
  let veryLong = '';
  let sysmis = -Number.MAX_VALUE;
  const latin = (b: Uint8Array) => String.fromCharCode(...b);
  for (;;) {
    if (pos + 4 > bytes.length) throw new Error('The .sav file ended before its data.');
    const rec = i32();
    if (rec === 2) {
      const type = i32();
      const hasLabel = i32();
      const nMiss = i32();
      const print = i32();
      i32();
      const name = latin(raw(8)).trim();
      let label = '';
      if (hasLabel) {
        const n = i32();
        label = latin(raw(Math.ceil(n / 4) * 4)).slice(0, n);
      }
      const miss: number[] = [];
      let range: [number, number] | undefined;
      const nm = Math.abs(nMiss);
      const vals = Array.from({ length: nm }, () => f64());
      if (type === 0) {
        if (nMiss < 0) {
          range = [vals[0], vals[1]];
          miss.push(...vals.slice(2));
        } else miss.push(...vals);
      }
      if (type === -1) {
        slot++;
        if (vars.length) vars[vars.length - 1].slots++;
        continue;
      }
      vars.push({ name, width: type, label, missing: miss, range, fmtType: (print >> 16) & 0xff, slot, slots: 1 });
      slot++;
    } else if (rec === 3) {
      const n = i32();
      const pairs: { raw: Uint8Array; label: Uint8Array }[] = [];
      for (let k = 0; k < n; k++) {
        const v = raw(8);
        const len = bytes[pos];
        const lab = bytes.subarray(pos + 1, pos + 1 + len);
        pos += Math.ceil((len + 1) / 8) * 8;
        pairs.push({ raw: v, label: lab });
      }
      if (i32() !== 4) throw new Error('This .sav file has a value label record without its variable list.');
      const c = i32();
      const slots = Array.from({ length: c }, () => i32() - 1);
      labelSets.push({ pairs, slots });
    } else if (rec === 6) {
      const n = i32();
      pos += n * 80;
    } else if (rec === 7) {
      const sub = i32();
      const size = i32();
      const count = i32();
      const start = pos;
      if (sub === 3 && size === 4 && count >= 8) {
        const cc = dv.getInt32(start + 28, le);
        if (cc === 65001) encoding = 'utf-8';
        else if (cc === 1252 || cc === 2) encoding = cc === 2 ? 'ascii' : 'windows-1252';
        else if (cc > 0) encoding = `windows-${cc}`;
      } else if (sub === 4 && size === 8) sysmis = dv.getFloat64(start, le);
      else if (sub === 13) longNames = latin(bytes.subarray(start, start + size * count));
      else if (sub === 14) veryLong = latin(bytes.subarray(start, start + size * count));
      else if (sub === 20) encoding = latin(bytes.subarray(start, start + size * count)).trim().toLowerCase();
      pos = start + size * count;
    } else if (rec === 999) {
      i32();
      break;
    } else throw new Error(`This .sav file has a record type (${rec}) that Graph stat does not know.`);
  }
  const text = decoder(encoding === 'ascii' ? 'utf-8' : encoding);
  const longMap = new Map<string, string>();
  for (const kv of longNames.split('\t')) {
    const [k, v] = kv.split('=');
    if (k && v) longMap.set(k.trim(), text(new TextEncoder().encode(v)) || v);
  }
  const veryLongMap = new Map<string, number>();
  for (const kv of veryLong.split(/\0\t|\t|\0/)) {
    const [k, v] = kv.split('=');
    if (k && v) veryLongMap.set(k.trim(), Number(v));
  }

  // Data, as a stream of 8-byte slots.
  const caseSlots = slot;
  let stream: Uint8Array;
  if (compression === 2) {
    const zhOfs = Number(dv.getBigInt64(pos + 8, le));
    const ztLen = Number(dv.getBigInt64(pos + 16, le));
    const zt = zhOfs;
    const blocks = dv.getInt32(zt + 20, le);
    const parts: Uint8Array[] = [];
    for (let k = 0; k < blocks; k++) {
      const e = zt + 24 + k * 24;
      const cOfs = Number(dv.getBigInt64(e + 8, le));
      const cSize = dv.getInt32(e + 20, le);
      parts.push(unzlibSync(bytes.subarray(cOfs, cOfs + cSize)));
    }
    void ztLen;
    const total = parts.reduce((a, b) => a + b.length, 0);
    stream = new Uint8Array(total);
    let o = 0;
    for (const p of parts) stream.set(p, o), (o += p.length);
  } else stream = bytes.subarray(pos);
  const sdv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const cells: { num: number; raw: Uint8Array }[][] = [];
  const maxCases = ncases >= 0 ? ncases : Infinity;
  if (compression === 0) {
    for (let r = 0; r < maxCases && (r + 1) * caseSlots * 8 <= stream.length; r++) {
      const row: { num: number; raw: Uint8Array }[] = [];
      for (let s = 0; s < caseSlots; s++) {
        const o = (r * caseSlots + s) * 8;
        row.push({ num: sdv.getFloat64(o, le), raw: stream.subarray(o, o + 8) });
      }
      cells.push(row);
    }
  } else {
    const SPACES = new Uint8Array(8).fill(32);
    let p = 0;
    let row: { num: number; raw: Uint8Array }[] = [];
    let done = false;
    while (!done && p + 8 <= stream.length && cells.length < maxCases) {
      const cmd = stream.subarray(p, p + 8);
      p += 8;
      for (let k = 0; k < 8 && !done; k++) {
        const c = cmd[k];
        let cell: { num: number; raw: Uint8Array } | null = null;
        if (c === 0) continue;
        if (c === 252) done = true;
        else if (c === 253) {
          cell = { num: sdv.getFloat64(p, le), raw: stream.subarray(p, p + 8) };
          p += 8;
        } else if (c === 254) cell = { num: NaN, raw: SPACES };
        else if (c === 255) cell = { num: NaN, raw: SPACES };
        else {
          const b = new Uint8Array(8);
          new DataView(b.buffer).setFloat64(0, c - bias, le);
          cell = { num: c - bias, raw: b };
        }
        if (cell) {
          row.push(cell);
          if (row.length === caseSlots) {
            cells.push(row);
            row = [];
            if (cells.length >= maxCases) done = true;
          }
        }
      }
    }
  }

  // Merge the segments of very long strings into their first variable.
  const shown: (V & { segs: V[] })[] = [];
  for (let k = 0; k < vars.length; k++) {
    const v = vars[k];
    const w = veryLongMap.get(v.name);
    if (w && w > 255) {
      const nseg = Math.ceil(w / 252);
      shown.push({ ...v, width: w, segs: vars.slice(k, k + nseg) });
      k += nseg - 1;
    } else shown.push({ ...v, segs: [v] });
  }
  const valueLabels = new Map<number, Map<string, string>>();
  for (const ls of labelSets)
    for (const s of ls.slots) {
      const m = valueLabels.get(s) ?? new Map<string, string>();
      for (const pr of ls.pairs) {
        const v = vars.find((x) => x.slot === s);
        const key = v && v.width > 0 ? text(pr.raw) : numText(new DataView(pr.raw.buffer, pr.raw.byteOffset, 8).getFloat64(0, le));
        m.set(key, text(pr.label));
      }
      valueLabels.set(s, m);
    }
  const DATE_TYPES = new Set([20, 23, 24, 28, 29, 30, 38, 39]);
  const SPSS_EPOCH = Date.UTC(1582, 9, 14);
  const header = shown.map((v) => longMap.get(v.name) ?? v.name);
  const grid: Grid = [header];
  for (const row of cells) {
    grid.push(
      shown.map((v) => {
        if (v.width > 0) {
          const parts = v.segs.map((sg, i) => {
            const b = new Uint8Array(sg.slots * 8);
            for (let s = 0; s < sg.slots; s++) b.set(row[sg.slot + s]?.raw ?? new Uint8Array(8), s * 8);
            const len = i < v.segs.length - 1 ? 252 : Math.min(sg.width, sg.slots * 8);
            return b.subarray(0, len);
          });
          const all = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
          let o = 0;
          for (const pp of parts) all.set(pp, o), (o += pp.length);
          const s = text(all);
          return valueLabels.get(v.slot)?.get(s) ?? s;
        }
        const x = row[v.slot]?.num;
        if (x === undefined || Number.isNaN(x) || x === sysmis || x <= -Number.MAX_VALUE) return '';
        if (v.missing.includes(x) || (v.range && x >= v.range[0] && x <= v.range[1])) return '';
        const lab = valueLabels.get(v.slot)?.get(numText(x));
        if (lab !== undefined) return lab;
        if (DATE_TYPES.has(v.fmtType)) return isoDate(SPSS_EPOCH + x * 1000);
        if (v.fmtType === 22) return isoDate(SPSS_EPOCH + x * 1000);
        return numText(x);
      }),
    );
  }
  return [{ name: 'Data', grid }];
}

// ---------------- Stata .dta ----------------

export function readDta(bytes: Uint8Array): Sheets {
  const head = strFromU8(bytes.subarray(0, 64), true);
  return head.startsWith('<stata_dta>') ? readDtaNew(bytes) : readDtaOld(bytes);
}

const STATA_EPOCH = Date.UTC(1960, 0, 1);
function stataNumber(v: number, fmt: string): string {
  const f = fmt.toLowerCase();
  if (f.startsWith('%td') || f.startsWith('%d')) return isoDate(STATA_EPOCH + v * 86400000);
  if (f.startsWith('%tc')) return isoDate(STATA_EPOCH + v);
  return numText(v);
}

function readDtaOld(bytes: Uint8Array): Sheets {
  const release = bytes[0];
  if (release < 113 || release > 115) throw new Error(`Stata files of version ${release} cannot be read. Save the file in Stata 13 or later format (saveold works too).`);
  const le = bytes[1] === 2;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nvar = dv.getUint16(4, le);
  const nobs = dv.getUint32(6, le);
  let pos = 10 + 81 + 18;
  const types = Array.from(bytes.subarray(pos, pos + nvar));
  pos += nvar;
  const text = decoder('windows-1252');
  const names = Array.from({ length: nvar }, (_, k) => text(bytes.subarray(pos + k * 33, pos + k * 33 + 33)));
  pos += nvar * 33 + 2 * (nvar + 1);
  const fw = release >= 114 ? 49 : 12;
  const fmts = Array.from({ length: nvar }, (_, k) => text(bytes.subarray(pos + k * fw, pos + (k + 1) * fw)));
  pos += nvar * fw;
  const lblNames = Array.from({ length: nvar }, (_, k) => text(bytes.subarray(pos + k * 33, pos + (k + 1) * 33)));
  pos += nvar * 33 + nvar * 81;
  for (;;) {
    const t = bytes[pos];
    const len = dv.getInt32(pos + 1, le);
    pos += 5;
    if (t === 0) break;
    pos += len;
  }
  const width = (t: number) => (t <= 244 ? t : t === 251 ? 1 : t === 252 ? 2 : t === 253 ? 4 : t === 254 ? 4 : 8);
  const rowLen = types.reduce((a, t) => a + width(t), 0);
  const dataStart = pos;
  const labels = readOldLabels(bytes, dataStart + rowLen * nobs, le, text);
  const grid: Grid = [names];
  for (let r = 0; r < nobs; r++) {
    let o = dataStart + r * rowLen;
    const row: string[] = [];
    for (let k = 0; k < nvar; k++) {
      const t = types[k];
      row.push(stataCell(dv, bytes, o, t <= 244 ? t : t === 251 ? 65530 : t === 252 ? 65529 : t === 253 ? 65528 : t === 254 ? 65527 : 65526, t <= 244, le, text, fmts[k], labels.get(lblNames[k])));
      o += width(t);
    }
    grid.push(row);
  }
  return [{ name: 'Data', grid }];
}

function stataCell(dv: DataView, bytes: Uint8Array, o: number, t: number, isStr: boolean, le: boolean, text: (b: Uint8Array) => string, fmt: string, lab: Map<number, string> | undefined, strl?: (o: number) => string): string {
  if (isStr) return text(bytes.subarray(o, o + t));
  if (t === 32768) return strl ? strl(o) : '';
  let v: number;
  let missing = false;
  switch (t) {
    case 65530:
      v = dv.getInt8(o);
      missing = v > 100;
      break;
    case 65529:
      v = dv.getInt16(o, le);
      missing = v > 32740;
      break;
    case 65528:
      v = dv.getInt32(o, le);
      missing = v > 2147483620;
      break;
    case 65527:
      v = dv.getFloat32(o, le);
      missing = v > 1.701e38 || Number.isNaN(v);
      break;
    default:
      v = dv.getFloat64(o, le);
      missing = v > 8.988e307 || Number.isNaN(v);
  }
  if (missing) return '';
  const l = lab?.get(v);
  if (l !== undefined) return l;
  return t === 65527 ? numText(Number(v.toPrecision(7))) : stataNumber(v, fmt);
}

function labelTable(dv: DataView, bytes: Uint8Array, t: number, le: boolean, text: (b: Uint8Array) => string): Map<number, string> {
  const n = dv.getInt32(t, le);
  const txtlen = dv.getInt32(t + 4, le);
  const m = new Map<number, string>();
  const txt0 = t + 8 + n * 8;
  for (let k = 0; k < n; k++) {
    const off = dv.getInt32(t + 8 + k * 4, le);
    const val = dv.getInt32(t + 8 + n * 4 + k * 4, le);
    let e = txt0 + off;
    while (e < txt0 + txtlen && bytes[e] !== 0) e++;
    m.set(val, text(bytes.subarray(txt0 + off, e)));
  }
  return m;
}

/** Value labels of old (113 to 115) files: tables follow the data until the end of the file. */
function readOldLabels(bytes: Uint8Array, start: number, le: boolean, text: (b: Uint8Array) => string): Map<string, Map<number, string>> {
  const out = new Map<string, Map<number, string>>();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = start;
  while (pos + 4 + 33 + 3 + 8 <= bytes.length) {
    const len = dv.getInt32(pos, le);
    if (len <= 0 || pos + 40 + len > bytes.length) break;
    out.set(text(bytes.subarray(pos + 4, pos + 37)), labelTable(dv, bytes, pos + 40, le, text));
    pos += 40 + len;
  }
  return out;
}

function readDtaNew(bytes: Uint8Array): Sheets {
  const s = (a: number, b: number) => strFromU8(bytes.subarray(a, b), true);
  const relM = /<release>(\d+)<\/release>/.exec(s(0, 200));
  const release = relM ? Number(relM[1]) : 0;
  if (release < 117 || release > 119) throw new Error(`Stata files of version ${release} cannot be read.`);
  const le = /<byteorder>LSF<\/byteorder>/.test(s(0, 200));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = s(0, 300).indexOf('<K>') + 3;
  const K = release === 119 ? dv.getUint32(pos, le) : dv.getUint16(pos, le);
  pos += release === 119 ? 4 : 2;
  pos += 7; // </K><N>
  const N = release === 117 ? dv.getUint32(pos, le) : Number(dv.getBigUint64(pos, le));
  const mapAt = s(0, 2000).indexOf('<map>') + 5;
  const map = Array.from({ length: 14 }, (_, k) => Number(dv.getBigUint64(mapAt + k * 8, le)));
  const nameLen = release === 117 ? 33 : 129;
  const fmtLen = release === 117 ? 49 : 57;
  const text = decoder(release === 117 ? 'windows-1252' : 'utf-8');
  const at = (k: number, tag: string) => map[k] + tag.length + 2;
  const tp = at(2, 'variable_types');
  const types = Array.from({ length: K }, (_, k) => dv.getUint16(tp + k * 2, le));
  const vn = at(3, 'varnames');
  const names = Array.from({ length: K }, (_, k) => text(bytes.subarray(vn + k * nameLen, vn + (k + 1) * nameLen)));
  const fm = at(5, 'formats');
  const fmts = Array.from({ length: K }, (_, k) => text(bytes.subarray(fm + k * fmtLen, fm + (k + 1) * fmtLen)));
  const ln = at(6, 'value_label_names');
  const lblNames = Array.from({ length: K }, (_, k) => text(bytes.subarray(ln + k * nameLen, ln + (k + 1) * nameLen)));
  const width = (t: number) => (t <= 2045 ? t : t === 32768 ? 8 : t === 65526 ? 8 : t === 65527 ? 4 : t === 65528 ? 4 : t === 65529 ? 2 : 1);
  const rowLen = types.reduce((a, t) => a + width(t), 0);
  const dataStart = at(9, 'data');
  // strL values live in <strls> as GSO blocks keyed by (variable, observation).
  const strls = new Map<string, string>();
  if (types.includes(32768)) {
    let p = at(10, 'strls');
    const end = map[11];
    while (p + 3 < end && s(p, p + 3) === 'GSO') {
      const v = dv.getUint32(p + 3, le);
      const o = release === 117 ? dv.getUint32(p + 7, le) : Number(dv.getBigUint64(p + 7, le));
      const q = p + 7 + (release === 117 ? 4 : 8);
      const t = bytes[q];
      const len = dv.getUint32(q + 1, le);
      const body = bytes.subarray(q + 5, q + 5 + len);
      strls.set(`${v}:${o}`, t === 130 ? text(body) : `(${len} bytes)`);
      p = q + 5 + len;
    }
  }
  const strl = (o: number) => {
    // (v, o) packed into 8 bytes: 4+4 bytes in 117, 2+6 in 118, 3+5 in 119.
    const vb = release === 117 ? 4 : release === 118 ? 2 : 3;
    const b = bytes.subarray(o, o + 8);
    const uint = (from: number, n: number) => {
      let x = 0;
      for (let k = 0; k < n; k++) x += b[le ? from + k : from + n - 1 - k] * 256 ** k;
      return x;
    };
    const v = le || release === 117 ? uint(0, vb) : uint(8 - vb, vb);
    const ob = le || release === 117 ? uint(vb, 8 - vb) : uint(0, 8 - vb);
    return v === 0 && ob === 0 ? '' : strls.get(`${v}:${ob}`) ?? '';
  };
  const fixed = new Map<string, Map<number, string>>();
  for (let p = at(11, 'value_labels'); s(p, p + 5) === '<lbl>'; ) {
    const len = dv.getInt32(p + 5, le);
    const name = text(bytes.subarray(p + 9, p + 9 + nameLen));
    const t = p + 9 + nameLen + 3;
    fixed.set(name, labelTable(dv, bytes, t, le, text));
    p = t + len + 6;
  }
  const grid: Grid = [names];
  for (let r = 0; r < N; r++) {
    let o = dataStart + r * rowLen;
    const row: string[] = [];
    for (let k = 0; k < K; k++) {
      const t = types[k];
      row.push(stataCell(dv, bytes, o, t, t <= 2045, le, text, fmts[k], fixed.get(lblNames[k]), strl));
      o += width(t);
    }
    grid.push(row);
  }
  return [{ name: 'Data', grid }];
}

// ---------------- SAS transport (.xpt, version 5) ----------------

function ibmFloat(b: Uint8Array, len: number): number | null {
  const first = b[0];
  let restZero = true;
  for (let k = 1; k < len; k++) if (b[k]) restZero = false;
  if (restZero && (first === 0x2e || first === 0x5f || (first >= 0x41 && first <= 0x5a))) return null;
  if (restZero && first === 0) return 0;
  const sign = first & 0x80 ? -1 : 1;
  const exp = (first & 0x7f) - 64;
  let mant = 0;
  for (let k = 1; k < 8; k++) mant = mant * 256 + (k < len ? b[k] : 0);
  return sign * (mant / 2 ** 56) * 16 ** exp;
}

export function readXpt(bytes: Uint8Array): Sheets {
  const rec = (k: number) => strFromU8(bytes.subarray(k * 80, k * 80 + 80), true);
  if (!rec(0).startsWith('HEADER RECORD*******LIBRARY HEADER RECORD')) {
    if (rec(0).includes('LIBV8')) throw new Error('SAS transport version 8 files cannot be read yet. Save as version 5 (the XPORT engine) instead.');
    throw new Error('This is not a SAS transport (.xpt) file.');
  }
  const out: Sheets = [];
  const text = decoder('windows-1252');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let k = 3;
  const nrec = Math.floor(bytes.length / 80);
  while (k < nrec && rec(k).startsWith('HEADER RECORD*******MEMBER')) {
    const nsLen = Number(rec(k).slice(74, 78)) || 140;
    const dsName = text(bytes.subarray((k + 2) * 80 + 8, (k + 2) * 80 + 16));
    k += 4;
    const nsHead = rec(k);
    if (!nsHead.includes('NAMESTR')) throw new Error('This .xpt file has no variable list.');
    const nvar = Number(nsHead.slice(54, 58));
    k++;
    const ns0 = k * 80;
    const vars = Array.from({ length: nvar }, (_, i) => {
      const o = ns0 + i * nsLen;
      return {
        num: dv.getInt16(o, false) === 1,
        len: dv.getInt16(o + 4, false),
        name: text(bytes.subarray(o + 8, o + 16)),
        label: text(bytes.subarray(o + 16, o + 56)),
        fmt: text(bytes.subarray(o + 56, o + 64)),
        pos: dv.getInt32(o + 84, false),
      };
    });
    k += Math.ceil((nvar * nsLen) / 80);
    if (!rec(k).includes('OBS')) throw new Error('This .xpt file has no observations header.');
    k++;
    const rowLen = vars.reduce((a, v) => Math.max(a, v.pos + v.len), 0);
    let p = k * 80;
    // The member ends at the next MEMBER header or at the end of the file.
    let end = bytes.length;
    for (let q = k; q < nrec; q++)
      if (rec(q).startsWith('HEADER RECORD*******MEMBER')) {
        end = q * 80;
        break;
      }
    const grid: Grid = [vars.map((v) => v.name)];
    while (rowLen > 0 && p + rowLen <= end) {
      const row = bytes.subarray(p, p + rowLen);
      // Trailing padding is spaces; a row of only spaces ends the data.
      if (row.every((b) => b === 32)) break;
      grid.push(
        vars.map((v) => {
          const cell = row.subarray(v.pos, v.pos + v.len);
          if (!v.num) return text(cell);
          const x = ibmFloat(cell, v.len);
          if (x === null) return '';
          const f = v.fmt.toUpperCase();
          if (/^(DATE|YYMMDD|MMDDYY|DDMMYY|E8601DA)/.test(f)) return isoDate(STATA_EPOCH + x * 86400000);
          if (/^(DATETIME|E8601DT)/.test(f)) return isoDate(STATA_EPOCH + x * 1000);
          return numText(Number(x.toPrecision(15)));
        }),
      );
      p += rowLen;
    }
    out.push({ name: dsName || `Data ${out.length + 1}`, grid });
    k = Math.ceil(p / 80);
    while (k < nrec && !rec(k).startsWith('HEADER RECORD*******MEMBER')) k++;
  }
  if (!out.length) throw new Error('No data sets were found in this .xpt file.');
  return out;
}

// ---------------- OpenDocument spreadsheet (.ods) ----------------

export function readOds(bytes: Uint8Array): Sheets {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === 'content.xml' });
  } catch {
    throw new Error('This .ods file could not be opened.');
  }
  if (!files['content.xml']) throw new Error('This .ods file has no content.');
  const root = parseXml(strFromU8(files['content.xml']));
  const tables: XNode[] = [];
  const walk = (n: XNode) => {
    for (const c of n.children) {
      if (local(c.name) === 'table' && c.name.startsWith('table:')) tables.push(c);
      else walk(c);
    }
  };
  walk(root);
  const out: Sheets = [];
  for (const t of tables) {
    const grid: Grid = [];
    const rows: XNode[] = [];
    const collect = (n: XNode) => {
      for (const c of n.children) {
        const nm = local(c.name);
        if (nm === 'table-row') rows.push(c);
        else if (nm === 'table-rows' || nm === 'table-row-group' || nm === 'table-header-rows') collect(c);
      }
    };
    collect(t);
    for (const r of rows) {
      const row: string[] = [];
      for (const c of r.children) {
        const nm = local(c.name);
        if (nm !== 'table-cell' && nm !== 'covered-table-cell') continue;
        const rep = Math.min(Number(c.attrs['table:number-columns-repeated'] ?? 1) || 1, 2000);
        const type = c.attrs['office:value-type'];
        let v = '';
        if (type === 'float' || type === 'percentage' || type === 'currency') v = c.attrs['office:value'] !== undefined && c.attrs['office:value'] !== '' ? numText(Number(c.attrs['office:value'])) : '';
        else if (type === 'date') v = (c.attrs['office:date-value'] ?? '').replace('T00:00:00', '').replace('T', ' ');
        else if (type === 'boolean') v = c.attrs['office:boolean-value'] === 'true' ? '1' : '0';
        else v = kids(c, 'p').map((p) => allText(p)).join('\n');
        for (let k = 0; k < rep; k++) row.push(v);
      }
      while (row.length && row[row.length - 1] === '') row.pop();
      const rep = Math.min(Number(r.attrs['table:number-rows-repeated'] ?? 1) || 1, row.length ? 100000 : 1);
      for (let k = 0; k < rep; k++) grid.push(row.slice());
    }
    while (grid.length && !grid[grid.length - 1].length) grid.pop();
    out.push({ name: t.attrs['table:name'] ?? `Sheet ${out.length + 1}`, grid });
  }
  if (!out.length) throw new Error('No sheets were found in this .ods file.');
  return out;
}

// ---------------- JSON ----------------

const cellText = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'number' ? numText(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function readJsonData(text: string): Sheets {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch (e) {
    throw new Error(`This JSON file could not be read: ${(e as Error).message}`);
  }
  const fromRecords = (arr: Record<string, unknown>[]): Grid => {
    const keys: string[] = [];
    for (const r of arr) for (const k of Object.keys(r ?? {})) if (!keys.includes(k)) keys.push(k);
    return [keys, ...arr.map((r) => keys.map((k) => cellText(r?.[k])))];
  };
  const grid = ((): Grid => {
    if (Array.isArray(d)) {
      if (d.every((r) => Array.isArray(r))) return (d as unknown[][]).map((r) => r.map(cellText));
      if (d.every((r) => r && typeof r === 'object')) return fromRecords(d as Record<string, unknown>[]);
      return [['Value'], ...d.map((v) => [cellText(v)])];
    }
    if (d && typeof d === 'object') {
      const o = d as Record<string, unknown>;
      if (Array.isArray(o.columns) && Array.isArray(o.data)) {
        const rows = o.data as unknown[][];
        const g: Grid = [(o.columns as unknown[]).map(cellText), ...rows.map((r) => (Array.isArray(r) ? r.map(cellText) : [cellText(r)]))];
        if (Array.isArray(o.index)) {
          g[0].unshift('');
          rows.forEach((_, i) => g[i + 1].unshift(cellText((o.index as unknown[])[i])));
        }
        return g;
      }
      for (const k of ['data', 'records', 'rows', 'values']) if (Array.isArray(o[k]) && (o[k] as unknown[]).every((r) => r && typeof r === 'object' && !Array.isArray(r))) return fromRecords(o[k] as Record<string, unknown>[]);
      const keys = Object.keys(o);
      if (keys.length && keys.every((k) => Array.isArray(o[k]))) {
        const n = Math.max(...keys.map((k) => (o[k] as unknown[]).length));
        return [keys, ...Array.from({ length: n }, (_, r) => keys.map((k) => cellText((o[k] as unknown[])[r])))];
      }
      if (keys.length && keys.every((k) => o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]))) {
        // pandas "columns" orient: { column: { rowKey: value } }
        const rowKeys: string[] = [];
        for (const k of keys) for (const rk of Object.keys(o[k] as object)) if (!rowKeys.includes(rk)) rowKeys.push(rk);
        return [['', ...keys], ...rowKeys.map((rk) => [rk, ...keys.map((k) => cellText((o[k] as Record<string, unknown>)[rk]))])];
      }
    }
    throw new Error('This JSON file does not hold a table. Use an array of records, an object of columns, or {"columns": [...], "data": [[...]]}.');
  })();
  return [{ name: 'Data', grid }];
}
