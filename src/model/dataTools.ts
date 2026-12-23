// Data tools (0.19): formula columns, recode and bin, wide <-> long reshaping, and merging tables.
import type { DataSet, DataTable } from './types';
import { isExcluded, makeMultivarTable, makeTable } from './table';
import { looksLikeDates, parseDate, type DateOrder } from './dates';
import { newId } from './ids';

// ---------------------------------------------------------------- formulas

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string } | { t: 'str'; v: string };
type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'var'; name: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; f: string; args: Node[] };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(src.slice(i));
      if (!m) throw new Error(`Cannot read the number at "${src.slice(i, i + 8)}".`);
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (c === '[') {
      const e = src.indexOf(']', i);
      if (e < 0) throw new Error('A column name in [brackets] is not closed.');
      out.push({ t: 'id', v: src.slice(i + 1, e).trim() });
      i = e + 1;
    } else if (c === '"' || c === "'") {
      const e = src.indexOf(c, i + 1);
      if (e < 0) throw new Error('A text in quotes is not closed.');
      out.push({ t: 'str', v: src.slice(i + 1, e) });
      i = e + 1;
    } else if (/[A-Za-z_\u00c0-\uffff]/.test(c)) {
      const m = /^[A-Za-z_\u00c0-\uffff][A-Za-z0-9_\u00c0-\uffff]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
    } else {
      const two = src.slice(i, i + 2);
      if (['<=', '>=', '==', '!=', '&&', '||', '<>'].includes(two)) {
        out.push({ t: 'op', v: two === '<>' ? '!=' : two });
        i += 2;
      } else if ('+-*/^(),<>=!'.includes(c)) {
        out.push({ t: 'op', v: c === '=' ? '==' : c });
        i++;
      } else throw new Error(`"${c}" cannot be used in a formula.`);
    }
  }
  return out;
}

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '^': 8 };

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`Expected "${v}" in the formula.`);
    p++;
  };
  const primary = (): Node => {
    const t = peek();
    if (!t) throw new Error('The formula ends too early.');
    if (t.t === 'num') return p++, { k: 'num', v: t.v };
    if (t.t === 'str') return p++, { k: 'str', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      p++;
      const e = expr(0);
      expect(')');
      return e;
    }
    if (t.t === 'op' && (t.v === '-' || t.v === '+' || t.v === '!')) {
      p++;
      return { k: 'un', op: t.v, a: expr(7) };
    }
    if (t.t === 'id') {
      p++;
      if (isOp('(')) {
        p++;
        const args: Node[] = [];
        if (!isOp(')')) {
          args.push(expr(0));
          while (isOp(',')) {
            p++;
            args.push(expr(0));
          }
        }
        expect(')');
        return { k: 'call', f: t.v.toLowerCase(), args };
      }
      return { k: 'var', name: t.v };
    }
    throw new Error(`Unexpected "${t.v}" in the formula.`);
  };
  const expr = (min: number): Node => {
    let a = primary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || PREC[t.v] === undefined || PREC[t.v] < min) return a;
      p++;
      const right = t.v === '^' ? PREC[t.v] : PREC[t.v] + 1;
      a = { k: 'bin', op: t.v, a, b: expr(right) };
    }
  };
  const tree = expr(0);
  if (p < toks.length) throw new Error(`Unexpected "${(toks[p] as { v: unknown }).v}" in the formula.`);
  return tree;
}

type Val = number | string | null;
const numOf = (v: Val): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const FUNCS: Record<string, (a: Val[]) => Val> = {
  ln: ([x]) => (numOf(x) !== null && (x as number) > 0 ? Math.log(x as number) : null),
  log: ([x]) => (numOf(x) !== null && (x as number) > 0 ? Math.log10(x as number) : null),
  log10: ([x]) => (numOf(x) !== null && (x as number) > 0 ? Math.log10(x as number) : null),
  log2: ([x]) => (numOf(x) !== null && (x as number) > 0 ? Math.log2(x as number) : null),
  exp: ([x]) => (numOf(x) !== null ? Math.exp(x as number) : null),
  sqrt: ([x]) => (numOf(x) !== null && (x as number) >= 0 ? Math.sqrt(x as number) : null),
  abs: ([x]) => (numOf(x) !== null ? Math.abs(x as number) : null),
  round: ([x, d]) => (numOf(x) !== null ? Math.round((x as number) * 10 ** (numOf(d) ?? 0)) / 10 ** (numOf(d) ?? 0) : null),
  floor: ([x]) => (numOf(x) !== null ? Math.floor(x as number) : null),
  ceil: ([x]) => (numOf(x) !== null ? Math.ceil(x as number) : null),
  min: (a) => (a.every((x) => numOf(x) !== null) && a.length ? Math.min(...(a as number[])) : null),
  max: (a) => (a.every((x) => numOf(x) !== null) && a.length ? Math.max(...(a as number[])) : null),
  mean: (a) => (a.every((x) => numOf(x) !== null) && a.length ? (a as number[]).reduce((s, x) => s + x, 0) / a.length : null),
  sum: (a) => (a.every((x) => numOf(x) !== null) ? (a as number[]).reduce((s, x) => s + x, 0) : null),
  if: ([c, a, b]) => (c === null ? null : c ? a ?? null : b ?? null),
  isblank: ([x]) => (x === null ? 1 : 0),
};

export const FORMULA_HELP =
  'Use column names (in [brackets] when they have spaces), numbers, + - * / ^, comparisons (< > <= >= = !=), && and ||, and the functions ln, log (base 10), log2, exp, sqrt, abs, round(x, digits), floor, ceil, min, max, mean, sum, if(test, then, else) and isblank. "row" is the row number.';

/** Compile a formula against a table's columns. Returns a function of the row, or throws with a readable message. */
export function compileFormula(expr: string, table: DataTable, self?: string): (row: number) => Val {
  if (!expr.trim()) throw new Error('Type a formula.');
  const tree = parse(expr);
  const cols = new Map<string, DataSet>();
  for (const ds of table.dataSets) cols.set(ds.title.toLowerCase(), ds);
  const check = (n: Node) => {
    if (n.k === 'var') {
      const key = n.name.toLowerCase();
      if (key !== 'row' && !cols.has(key)) throw new Error(`There is no column named "${n.name}".`);
      if (self && key === self.toLowerCase()) throw new Error('A formula cannot use its own column.');
    }
    if (n.k === 'call' && !FUNCS[n.f]) throw new Error(`Unknown function "${n.f}".`);
    if (n.k === 'un') check(n.a);
    if (n.k === 'bin') (check(n.a), check(n.b));
    if (n.k === 'call') n.args.forEach(check);
  };
  check(tree);
  const ev = (n: Node, r: number): Val => {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'str':
        return n.v;
      case 'var': {
        if (n.name.toLowerCase() === 'row') return r + 1;
        const ds = cols.get(n.name.toLowerCase())!;
        if (isExcluded(ds, 0, r)) return null;
        const t = ds.text?.[r];
        if (t !== undefined && t !== null && t !== '') return t;
        const v = ds.sub[0]?.[r];
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
      }
      case 'un': {
        const a = ev(n.a, r);
        if (n.op === '!') return a === null ? null : a ? 0 : 1;
        if (numOf(a) === null) return null;
        return n.op === '-' ? -(a as number) : (a as number);
      }
      case 'bin': {
        const a = ev(n.a, r);
        const b = ev(n.b, r);
        if (a === null || b === null) return null;
        if (n.op === '==') return a === b || (typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()) ? 1 : 0;
        if (n.op === '!=') return a === b ? 0 : 1;
        if (n.op === '&&') return a && b ? 1 : 0;
        if (n.op === '||') return a || b ? 1 : 0;
        if (typeof a !== 'number' || typeof b !== 'number') return null;
        switch (n.op) {
          case '+':
            return a + b;
          case '-':
            return a - b;
          case '*':
            return a * b;
          case '/':
            return b === 0 ? null : a / b;
          case '^': {
            const v = a ** b;
            return Number.isFinite(v) ? v : null;
          }
          case '<':
            return a < b ? 1 : 0;
          case '<=':
            return a <= b ? 1 : 0;
          case '>':
            return a > b ? 1 : 0;
          case '>=':
            return a >= b ? 1 : 0;
        }
        return null;
      }
      case 'call': {
        if (n.f === 'if') {
          const c = ev(n.args[0], r);
          return c === null ? null : c ? (n.args[1] ? ev(n.args[1], r) : null) : n.args[2] ? ev(n.args[2], r) : null;
        }
        return FUNCS[n.f](n.args.map((x) => ev(x, r)));
      }
    }
  };
  return (r) => ev(tree, r);
}

/** Fill a formula column (a data set with `formula`) from the other columns. Writes only cells that change. */
export function fillFormula(table: DataTable, ds: DataSet): string | null {
  if (!ds.formula) return null;
  let f: (r: number) => Val;
  try {
    f = compileFormula(ds.formula, table, ds.title);
  } catch (e) {
    return (e as Error).message;
  }
  const rows = table.rowCount;
  const nums: (number | null)[] = [];
  const texts: (string | null)[] = [];
  let anyText = false;
  for (let r = 0; r < rows; r++) {
    const v = f(r);
    if (typeof v === 'string') {
      anyText = true;
      texts.push(v);
      nums.push(null);
    } else {
      texts.push(null);
      nums.push(typeof v === 'number' && Number.isFinite(v) ? v : null);
    }
  }
  if (!ds.sub[0]) ds.sub[0] = [];
  for (let r = 0; r < rows; r++) if (ds.sub[0][r] !== nums[r]) ds.sub[0][r] = nums[r];
  if (ds.sub[0].length > rows) ds.sub[0].length = rows;
  if (anyText) {
    if (!ds.text) ds.text = Array(rows).fill(null);
    for (let r = 0; r < rows; r++) if (ds.text[r] !== texts[r]) ds.text[r] = texts[r];
  } else if (ds.text) delete ds.text;
  return null;
}

/** Recompute every formula column of a table (after any edit). */
export function refreshFormulas(table: DataTable) {
  if (!table.dataSets.some((d) => d.formula)) return;
  // Formulas may use other formula columns: two passes settle a chain of two, which covers almost every use.
  for (let pass = 0; pass < 2; pass++) for (const ds of table.dataSets) if (ds.formula) fillFormula(table, ds);
}

// ---------------------------------------------------------------- recode and bin

export type BinSpec =
  | { mode: 'cuts'; cuts: number[]; labels?: string[] }
  | { mode: 'equal'; n: number }
  | { mode: 'quantile'; n: number }
  | { mode: 'map'; pairs: { from: string; to: string }[]; other?: string };

const fmt = (v: number) => String(+v.toPrecision(4));

function valueAt(ds: DataSet, r: number): number | string | null {
  const t = ds.text?.[r];
  if (t !== undefined && t !== null && t !== '') return t;
  const v = ds.sub[0]?.[r];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The new text column's labels for each row of a column, binned or recoded. */
export function binColumn(table: DataTable, ds: DataSet, spec: BinSpec): (string | null)[] {
  const rows = table.rowCount;
  const vals = Array.from({ length: rows }, (_, r) => valueAt(ds, r));
  if (spec.mode === 'map') {
    const m = new Map(spec.pairs.filter((p) => p.from.trim() !== '').map((p) => [p.from.trim().toLowerCase(), p.to]));
    return vals.map((v) => {
      if (v === null) return null;
      const key = (typeof v === 'number' ? fmt(v) : v).trim().toLowerCase();
      if (m.has(key)) return m.get(key)!;
      return spec.other !== undefined && spec.other !== '' ? spec.other : typeof v === 'number' ? fmt(v) : v;
    });
  }
  const nums = vals.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  if (!nums.length) throw new Error(`${ds.title} has no numbers to put into bins.`);
  let cuts: number[];
  if (spec.mode === 'cuts') cuts = [...spec.cuts].filter(Number.isFinite).sort((a, b) => a - b);
  else if (spec.mode === 'equal') {
    const lo = nums[0];
    const hi = nums[nums.length - 1];
    cuts = Array.from({ length: Math.max(1, spec.n) - 1 }, (_, i) => lo + ((hi - lo) * (i + 1)) / spec.n);
  } else {
    const q = (p: number) => {
      const pos = p * (nums.length - 1);
      const a = Math.floor(pos);
      return nums[a] + (nums[Math.min(a + 1, nums.length - 1)] - nums[a]) * (pos - a);
    };
    cuts = [...new Set(Array.from({ length: Math.max(1, spec.n) - 1 }, (_, i) => q((i + 1) / spec.n)))];
  }
  if (!cuts.length) throw new Error('Give at least one cut point.');
  const labels =
    spec.mode === 'cuts' && spec.labels && spec.labels.length === cuts.length + 1
      ? spec.labels
      : [`< ${fmt(cuts[0])}`, ...cuts.slice(1).map((c, i) => `${fmt(cuts[i])} to < ${fmt(c)}`), `≥ ${fmt(cuts[cuts.length - 1])}`];
  return vals.map((v) => {
    if (typeof v !== 'number') return null;
    let k = 0;
    while (k < cuts.length && v >= cuts[k]) k++;
    return labels[k];
  });
}

// ---------------------------------------------------------------- reshape

/** Wide to long: each data set becomes rows of a long table with a Group column, a Value column and the row it came from. */
export function wideToLong(t: DataTable): DataTable {
  const group: string[] = [];
  const value: (number | null)[] = [];
  const subject: (string | null)[] = [];
  const rep: number[] = [];
  const reps = Math.max(1, ...t.dataSets.map((d) => d.sub.length));
  for (const ds of t.dataSets) {
    ds.sub.forEach((col, k) =>
      col.forEach((v, r) => {
        if (typeof v !== 'number' || !Number.isFinite(v) || isExcluded(ds, k, r)) return;
        group.push(ds.title);
        value.push(v);
        subject.push(t.rowTitles[r] || (t.kind === 'xy' && t.x?.[r] !== undefined && t.x[r] !== null ? fmt(t.x[r] as number) : `Row ${r + 1}`));
        rep.push(k + 1);
      }),
    );
  }
  if (!value.length) throw new Error(`${t.name} has no values to reshape.`);
  const cols: { title: string; values: (number | string | null)[] }[] = [
    { title: t.kind === 'xy' ? t.xTitle || 'X' : 'Row', values: subject },
    { title: 'Group', values: group },
    { title: 'Value', values: value },
  ];
  if (reps > 1) cols.push({ title: 'Replicate', values: rep });
  return makeMultivarTable(`${t.name} (long)`, cols);
}

/** Long to wide: one column per group (from a text or number column), values from another, rows matched by an ID column or by order. */
export function longToWide(t: DataTable, groupId: string, valueId: string, idCol?: string): DataTable {
  const g = t.dataSets.find((d) => d.id === groupId);
  const v = t.dataSets.find((d) => d.id === valueId);
  const idDs = idCol ? t.dataSets.find((d) => d.id === idCol) : undefined;
  if (!g || !v) throw new Error('Choose the group column and the value column.');
  const groups: string[] = [];
  const ids: string[] = [];
  const cells = new Map<string, Map<string, number>>();
  const order = new Map<string, number>();
  for (let r = 0; r < t.rowCount; r++) {
    const gv = valueAt(g, r);
    const val = v.sub[0]?.[r];
    if (gv === null || typeof val !== 'number' || !Number.isFinite(val) || isExcluded(v, 0, r)) continue;
    const gk = typeof gv === 'number' ? fmt(gv) : gv;
    if (!groups.includes(gk)) groups.push(gk);
    let id: string;
    if (idDs) {
      const iv = valueAt(idDs, r);
      if (iv === null) continue;
      id = typeof iv === 'number' ? fmt(iv) : iv;
    } else {
      // Without an ID, the nth value of each group goes on row n.
      const n = order.get(gk) ?? 0;
      order.set(gk, n + 1);
      id = String(n);
    }
    if (!ids.includes(id)) ids.push(id);
    if (!cells.has(gk)) cells.set(gk, new Map());
    if (cells.get(gk)!.has(id)) throw new Error(`${idDs ? `ID ${id}` : 'A row'} appears twice in group ${gk}. Each ID can have one value per group.`);
    cells.get(gk)!.set(id, val);
  }
  if (!groups.length) throw new Error('No rows have both a group and a number.');
  const wide = makeTable(
    `${t.name} (wide)`,
    'raw',
    groups.map((gk) => ({ title: gk, values: [ids.map((id) => cells.get(gk)?.get(id) ?? null)] })),
  );
  if (idDs) wide.rowTitles = ids.slice();
  return wide;
}

// ---------------------------------------------------------------- merge

/** Join two multiple-variables tables: every row of the first, with the matching row of the second (by key, or by row order). */
export function mergeTables(a: DataTable, b: DataTable, keyA?: string, keyB?: string): { table: DataTable; unmatched: number } {
  const ka = keyA ? a.dataSets.find((d) => d.id === keyA) : undefined;
  const kb = keyB ? b.dataSets.find((d) => d.id === keyB) : undefined;
  const keyOf = (ds: DataSet, r: number) => {
    const v = valueAt(ds, r);
    return v === null ? null : (typeof v === 'number' ? fmt(v) : v).trim().toLowerCase();
  };
  const index = new Map<string, number>();
  if (kb) {
    for (let r = 0; r < b.rowCount; r++) {
      const k = keyOf(kb, r);
      if (k === null) continue;
      if (index.has(k)) throw new Error(`The key ${k} appears more than once in ${b.name}. Each key must be on one row there.`);
      index.set(k, r);
    }
  }
  const match = (r: number): number | null => {
    if (!ka || !kb) return r < b.rowCount ? r : null;
    const k = keyOf(ka, r);
    return k === null ? null : index.get(k) ?? null;
  };
  const cols: { title: string; values: (number | string | null)[] }[] = [];
  const taken = new Set<string>();
  const add = (ds: DataSet, rowOf: (r: number) => number | null, suffix: string) => {
    let title = ds.title;
    if (taken.has(title.toLowerCase())) title = `${title} ${suffix}`;
    taken.add(title.toLowerCase());
    cols.push({ title, values: Array.from({ length: a.rowCount }, (_, r) => {
      const src = rowOf(r);
      return src === null ? null : valueAt(ds, src);
    }) });
  };
  for (const ds of a.dataSets) add(ds, (r) => r, `(${a.name})`);
  for (const ds of b.dataSets) if (!kb || ds.id !== kb.id) add(ds, match, `(${b.name})`);
  let unmatched = 0;
  for (let r = 0; r < a.rowCount; r++) if (match(r) === null) unmatched++;
  const table = makeMultivarTable(`${a.name} + ${b.name}`, cols);
  return { table, unmatched };
}

/** A new formula column, titled and filled. */
export function newFormulaSet(table: DataTable, title: string, formula: string): DataSet {
  compileFormula(formula, table, title);
  const ds: DataSet = { id: newId(), title, sub: [Array(table.rowCount).fill(null)], excluded: [], formula };
  fillFormula({ ...table, dataSets: [...table.dataSets, ds] }, ds);
  return ds;
}

/**
 * Read a column as dates (0.27): its text is parsed into days since 1 January 1970, so every
 * analysis and graph treats it as a number, and the grid writes it back as a date.
 */
export function readAsDates(table: DataTable, which: number | 'x'): { order: DateOrder; read: number; failed: number } {
  const texts: string[] = [];
  if (which === 'x') for (let r = 0; r < table.rowCount; r++) texts.push(String(table.x?.[r] ?? ''));
  else {
    const ds = table.dataSets[which];
    for (let r = 0; r < table.rowCount; r++) texts.push(ds?.text?.[r] ?? (ds?.sub[0]?.[r] === null || ds?.sub[0]?.[r] === undefined ? '' : String(ds.sub[0][r])));
  }
  const { order } = looksLikeDates(texts);
  let read = 0;
  let failed = 0;
  for (const t of texts) {
    if (t.trim() === '') continue;
    if (parseDate(t, order) === null) failed++;
    else read++;
  }
  return { order, read, failed };
}

/** The values a column holds once it is read as dates: nulls where the text is not a date. */
export function datesOf(table: DataTable, which: number | 'x', order: DateOrder): (number | null)[] {
  const out: (number | null)[] = [];
  for (let r = 0; r < table.rowCount; r++) {
    let text: string;
    if (which === 'x') text = table.x?.[r] === null || table.x?.[r] === undefined ? '' : String(table.x[r]);
    else {
      const ds = table.dataSets[which];
      const v = ds?.sub[0]?.[r];
      text = ds?.text?.[r] ?? (v === null || v === undefined ? '' : String(v));
    }
    out.push(text.trim() === '' ? null : parseDate(text, order));
  }
  return out;
}

/** Days (or hours, or weeks) from one date column to another, as a new column of numbers. */
export function durationValues(table: DataTable, from: number, to: number, unit: 'days' | 'hours' | 'weeks'): (number | null)[] {
  const per = unit === 'hours' ? 24 : unit === 'weeks' ? 1 / 7 : 1;
  const a = table.dataSets[from];
  const b = table.dataSets[to];
  const out: (number | null)[] = [];
  for (let r = 0; r < table.rowCount; r++) {
    const x = a?.sub[0]?.[r];
    const y = b?.sub[0]?.[r];
    out.push(typeof x === 'number' && typeof y === 'number' ? +((y - x) * per).toFixed(9) : null);
  }
  return out;
}
