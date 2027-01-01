// Project search and data checks (0.19).
import type { DataTable, Id, Project } from './types';
import type { ResultState } from './store';
import { ruleSummary } from './rules';

export interface SearchHit {
  sheetId: Id;
  sheet: string;
  kind: 'data table' | 'results' | 'graph' | 'layout' | 'info';
  where: string;
  text: string;
}

/** Find text anywhere in the project: sheet names, column and row titles, cells, notes, graph titles and text, result labels. */
export function searchProject(p: Project, query: string, results: Record<string, ResultState> = {}, limit = 500): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  const has = (s: unknown) => s !== null && s !== undefined && String(s).toLowerCase().includes(q);
  const add = (h: SearchHit) => hits.length < limit && hits.push(h);
  const note = (id: Id, sheet: string, kind: SearchHit['kind']) => has(p.notes?.[id]) && add({ sheetId: id, sheet, kind, where: 'Sheet notes', text: p.notes![id] });
  for (const id of p.order) {
    const t = p.tables[id];
    if (t) {
      const k = 'data table';
      if (has(t.name)) add({ sheetId: id, sheet: t.name, kind: k, where: 'Sheet name', text: t.name });
      if (has(t.xTitle)) add({ sheetId: id, sheet: t.name, kind: k, where: 'X column title', text: t.xTitle! });
      t.dataSets.forEach((d, j) => {
        if (has(d.title)) add({ sheetId: id, sheet: t.name, kind: k, where: `Column ${j + 1} title`, text: d.title });
        if (has(d.formula)) add({ sheetId: id, sheet: t.name, kind: k, where: `Formula of ${d.title}`, text: d.formula! });
      });
      t.rowTitles.forEach((r, i) => has(r) && add({ sheetId: id, sheet: t.name, kind: k, where: `Row ${i + 1} title`, text: String(r) }));
      // Cell values: text cells always; numbers when the query looks like a number.
      const numeric = /^[-+.\d eE]+$/.test(q);
      t.dataSets.forEach((d) => {
        d.text?.forEach((s, i) => has(s) && add({ sheetId: id, sheet: t.name, kind: k, where: `${d.title}, row ${i + 1}`, text: String(s) }));
        if (numeric)
          d.sub.forEach((col, r) => col.forEach((v, i) => v !== null && String(v).toLowerCase().includes(q) && add({ sheetId: id, sheet: t.name, kind: k, where: `${d.title}${d.sub.length > 1 ? ` (${r + 1})` : ''}, row ${i + 1}`, text: String(v) })));
      });
      note(id, t.name, k);
      continue;
    }
    const a = p.analyses[id];
    if (a) {
      const k = 'results';
      if (has(a.name)) add({ sheetId: id, sheet: a.name, kind: k, where: 'Sheet name', text: a.name });
      const res = results[id];
      if (res?.status === 'ok' && res.result)
        for (const tab of res.result.tabs) for (const r of tab.rows) if (has(r.label)) add({ sheetId: id, sheet: a.name, kind: k, where: tab.title, text: r.label });
      note(id, a.name, k);
      continue;
    }
    const g = p.graphs[id];
    if (g) {
      const k = 'graph';
      if (has(g.name)) add({ sheetId: id, sheet: g.name, kind: k, where: 'Sheet name', text: g.name });
      if (has(g.title)) add({ sheetId: id, sheet: g.name, kind: k, where: 'Graph title', text: g.title });
      if (has(g.x?.title)) add({ sheetId: id, sheet: g.name, kind: k, where: 'X axis title', text: g.x.title });
      if (has(g.y?.title)) add({ sheetId: id, sheet: g.name, kind: k, where: 'Y axis title', text: g.y.title });
      g.drawings?.forEach((dr) => has(dr.text) && add({ sheetId: id, sheet: g.name, kind: k, where: 'Text on the graph', text: dr.text! }));
      note(id, g.name, k);
      continue;
    }
    const l = p.layouts?.[id];
    if (l) {
      if (has(l.name)) add({ sheetId: id, sheet: l.name, kind: 'layout', where: 'Sheet name', text: l.name });
      note(id, l.name, 'layout');
      continue;
    }
    const inf = p.infos?.[id];
    if (inf) {
      if (has(inf.name)) add({ sheetId: id, sheet: inf.name, kind: 'info', where: 'Sheet name', text: inf.name });
      if (has(inf.notes)) add({ sheetId: id, sheet: inf.name, kind: 'info', where: 'Notes', text: inf.notes });
      inf.constants.forEach((c) => (has(c.name) || has(c.value)) && add({ sheetId: id, sheet: inf.name, kind: 'info', where: 'Constant', text: `${c.name} = ${c.value}` }));
      continue;
    }
    const sc = p.scripts?.[id];
    if (sc) {
      if (has(sc.name)) add({ sheetId: id, sheet: sc.name, kind: 'info', where: 'Sheet name', text: sc.name });
      if (has(sc.code)) add({ sheetId: id, sheet: sc.name, kind: 'info', where: 'Script', text: sc.code });
    }
  }
  return hits;
}

export interface DataCheck {
  level: 'ok' | 'info' | 'warn';
  text: string;
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
}

/** Checks of a data table before analysis: blanks, text in number columns, far-out values, constant columns, unequal n, repeated rows and IDs. */
export function checkTable(t: DataTable): DataCheck[] {
  const out: DataCheck[] = [];
  const n = t.rowCount;
  const cols = t.dataSets.flatMap((d) => d.sub.map((col, r) => ({ d, r, name: d.sub.length > 1 ? `${d.title} (${r + 1})` : d.title, col: col.slice(0, n), ex: new Set(d.excluded.filter((k) => k.startsWith(`${r}:`)).map((k) => +k.split(':')[1])) })));
  const isText = (c: (typeof cols)[number]) => c.r === 0 && !!c.d.text?.some((s) => s !== null && s !== '');
  const numCols = cols.filter((c) => !isText(c) && c.col.some((v) => v !== null));
  // Text columns (multiple variables tables) and number columns with some text typed in.
  for (const c of cols) {
    if (!isText(c)) continue;
    const numbers = c.col.filter((v) => v !== null).length;
    const texts = c.d.text!.filter((s) => s !== null && s !== '').length;
    if (numbers && texts) out.push({ level: 'warn', text: `${c.name} mixes ${numbers} number${numbers === 1 ? '' : 's'} and ${texts} text value${texts === 1 ? '' : 's'}. Analyses use only the numbers; check whether the text is a typo (such as "1,5" or "<0.1").` });
    else {
      const levels = new Set(c.d.text!.filter((s) => s).map((s) => String(s).trim()));
      const lower = new Set([...levels].map((s) => s.toLowerCase()));
      if (lower.size < levels.size) out.push({ level: 'warn', text: `${c.name} has categories that differ only in capitals (such as "male" and "Male"); they count as different groups.` });
      const spaced = c.d.text!.filter((s) => s && s !== s.trim()).length;
      if (spaced) out.push({ level: 'warn', text: `${c.name} has ${spaced} text value${spaced === 1 ? '' : 's'} with spaces at the start or end.` });
    }
  }
  // Blanks
  const lastRow = Math.max(-1, ...cols.map((c) => c.col.reduce<number>((m, v, i) => (v !== null || (c.r === 0 && c.d.text?.[i]) ? i : m), -1)));
  const blanks = numCols.map((c) => ({ c, b: c.col.slice(0, lastRow + 1).filter((v, i) => v === null && !(c.r === 0 && c.d.text?.[i])).length })).filter((x) => x.b);
  if (blanks.length) out.push({ level: 'info', text: `Blank cells: ${blanks.map((x) => `${x.c.name} (${x.b})`).join(', ')}.` });
  else if (numCols.length) out.push({ level: 'ok', text: 'No blank cells.' });
  // Unequal n
  if (['column', 'nested'].includes(t.kind) && numCols.length > 1) {
    const ns = numCols.map((c) => c.col.filter((v, i) => v !== null && !c.ex.has(i)).length);
    const lo = Math.min(...ns);
    const hi = Math.max(...ns);
    if (lo && hi / lo >= 2) out.push({ level: 'warn', text: `Very unequal group sizes (n from ${lo} to ${hi}). Tests that assume equal variances are less robust then; consider Welch's tests.` });
  }
  // Constant columns and far-out values
  for (const c of numCols) {
    const v = c.col.filter((x, i): x is number => x !== null && !c.ex.has(i));
    if (v.length >= 2 && v.every((x) => x === v[0])) out.push({ level: 'warn', text: `${c.name}: every value is ${v[0]}, so it has no variation.` });
    if (v.length >= 8) {
      const s = [...v].sort((a, b) => a - b);
      const q1 = quantile(s, 0.25);
      const q3 = quantile(s, 0.75);
      const iqr = q3 - q1;
      if (iqr > 0) {
        const far = v.filter((x) => x < q1 - 3 * iqr || x > q3 + 3 * iqr);
        if (far.length) out.push({ level: 'warn', text: `${c.name}: ${far.length} far-out value${far.length === 1 ? '' : 's'} (more than 3 IQR beyond the quartiles): ${far.slice(0, 6).join(', ')}${far.length > 6 ? ', …' : ''}. Check for typing errors.` });
      }
      if (s[0] < 0 && s[s.length - 1] > 0 && s.filter((x) => x < 0).length === 1) out.push({ level: 'info', text: `${c.name}: one negative value (${s[0]}) among positive values. Check the sign.` });
    }
  }
  // Rules a column must keep (0.32); the allowed range (0.24) is one of them and is checked below.
  for (const line of ruleSummary(t)) out.push({ level: 'warn', text: line });
  // Allowed ranges (0.24)
  for (const c of numCols) {
    const rg = c.d.range;
    if (!rg || (rg.min == null && rg.max == null)) continue;
    const bad: string[] = [];
    c.col.forEach((x, i) => {
      if (x !== null && ((rg.min != null && x < rg.min) || (rg.max != null && x > rg.max))) bad.push(`row ${i + 1}: ${x}`);
    });
    const span = rg.min != null && rg.max != null ? `${rg.min} to ${rg.max}` : rg.min != null ? `at least ${rg.min}` : `at most ${rg.max}`;
    if (bad.length) out.push({ level: 'warn', text: `${c.name}: ${bad.length} value${bad.length === 1 ? ' is' : 's are'} outside the allowed range (${span}): ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? `, and ${bad.length - 6} more` : ''}.` });
    else out.push({ level: 'ok', text: `${c.name}: every value is in the allowed range (${span}).` });
  }
  // Repeated row titles (IDs) and repeated rows
  const titles = t.rowTitles.slice(0, n).map((r) => (r ?? '').trim()).filter((r) => r);
  const dupT = [...new Set(titles.filter((r, i) => titles.indexOf(r) !== i))];
  if (dupT.length) out.push({ level: 'warn', text: `Repeated row titles: ${dupT.slice(0, 6).join(', ')}${dupT.length > 6 ? ', …' : ''}.` });
  if (['xy', 'multivar', 'survival'].includes(t.kind) && cols.length > 1) {
    const seen = new Map<string, number>();
    let dup = 0;
    const first: number[] = [];
    for (let i = 0; i <= lastRow; i++) {
      const key = JSON.stringify([t.x?.[i] ?? null, ...cols.map((c) => c.col[i] ?? (c.r === 0 ? c.d.text?.[i] ?? null : null))]);
      if (key.replace(/null|[[\],]/g, '') === '') continue;
      if (seen.has(key)) {
        dup++;
        if (first.length < 5) first.push(i + 1);
      } else seen.set(key, i);
    }
    if (dup) out.push({ level: 'warn', text: `${dup} row${dup === 1 ? ' repeats' : 's repeat'} an earlier row exactly (row${first.length === 1 ? '' : 's'} ${first.join(', ')}${dup > first.length ? ', …' : ''}). Was data pasted twice?` });
  }
  const ex = cols.reduce((s, c) => s + c.ex.size, 0);
  if (ex) out.push({ level: 'info', text: `${ex} excluded value${ex === 1 ? ' is' : 's are'} left out of analyses and graphs.` });
  if (!out.some((c) => c.level === 'warn')) out.push({ level: 'ok', text: 'No problems found.' });
  return out;
}
