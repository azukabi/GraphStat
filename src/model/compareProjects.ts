// Comparing two projects (0.32): this project against a saved version, or against another .gstat
// file. Sheets are matched by id first and by name second, so two files that started as copies of
// each other still line up.
import type { Analysis, DataTable, Graph, Project } from './types';

export type DiffKind = 'added' | 'removed' | 'changed';
export interface DiffLine {
  kind: DiffKind;
  text: string;
  detail?: string[];
}
export interface DiffSection {
  title: string;
  lines: DiffLine[];
}
export interface ProjectDiff {
  left: string;
  right: string;
  sections: DiffSection[];
  counts: { added: number; removed: number; changed: number };
}

type Named = { id: string; name: string };

/** Match sheets of one kind: by id where both have it, otherwise by name. */
export function matchSheets<T extends Named>(a: Record<string, T>, b: Record<string, T>): { both: [T, T][]; onlyA: T[]; onlyB: T[] } {
  const both: [T, T][] = [];
  const takenB = new Set<string>();
  const left = Object.values(a);
  const right = Object.values(b);
  for (const x of left) {
    const byId = b[x.id];
    if (byId) {
      both.push([x, byId]);
      takenB.add(byId.id);
    }
  }
  for (const x of left) {
    if (both.some(([l]) => l.id === x.id)) continue;
    const byName = right.find((y) => !takenB.has(y.id) && y.name.trim().toLowerCase() === x.name.trim().toLowerCase());
    if (byName) {
      both.push([x, byName]);
      takenB.add(byName.id);
    }
  }
  const onlyA = left.filter((x) => !both.some(([l]) => l.id === x.id));
  const onlyB = right.filter((y) => !takenB.has(y.id));
  return { both, onlyA, onlyB };
}

const cell = (v: number | null | undefined) => (v === null || v === undefined ? '(blank)' : String(v));

/** Which values differ between two versions of the same table. */
export function tableChanges(a: DataTable, b: DataTable, limit = 12): string[] {
  const out: string[] = [];
  let changed = 0;
  const n = Math.max(a.dataSets.length, b.dataSets.length);
  for (let i = 0; i < n; i++) {
    const da = a.dataSets[i];
    const db = b.dataSets[i];
    if (!da || !db) continue;
    if (da.title !== db.title) out.push(`Column ${i + 1} renamed: ${da.title} → ${db.title}`);
    const subs = Math.max(da.sub.length, db.sub.length);
    for (let k = 0; k < subs; k++) {
      const ca = da.sub[k] ?? [];
      const cb = db.sub[k] ?? [];
      for (let r = 0; r < Math.max(ca.length, cb.length); r++) {
        if ((ca[r] ?? null) !== (cb[r] ?? null)) {
          changed++;
          if (out.length < limit) out.push(`${db.title}, row ${r + 1}: ${cell(ca[r])} → ${cell(cb[r])}`);
        }
      }
    }
    const ta = da.text ?? [];
    const tb = db.text ?? [];
    for (let r = 0; r < Math.max(ta.length, tb.length); r++) {
      if ((ta[r] ?? '') !== (tb[r] ?? '')) {
        changed++;
        if (out.length < limit) out.push(`${db.title}, row ${r + 1}: ${ta[r] || '(blank)'} → ${tb[r] || '(blank)'}`);
      }
    }
  }
  if (a.dataSets.length !== b.dataSets.length) out.push(`${a.dataSets.length} → ${b.dataSets.length} columns`);
  if (a.rowCount !== b.rowCount) out.push(`${a.rowCount} → ${b.rowCount} rows`);
  const xa = a.x ?? [];
  const xb = b.x ?? [];
  let xc = 0;
  for (let r = 0; r < Math.max(xa.length, xb.length); r++) if ((xa[r] ?? null) !== (xb[r] ?? null)) xc++;
  if (xc) out.push(`${xc} X value${xc === 1 ? '' : 's'} changed`);
  if (changed > limit) out.push(`…and ${changed - out.filter((l) => l.includes('row ')).length} more values`);
  return out;
}

/** Which settings differ between two versions of the same analysis. */
export function paramChanges(a: Analysis, b: Analysis): string[] {
  const out: string[] = [];
  if (a.type !== b.type) out.push(`Analysis: ${a.type} → ${b.type}`);
  const keys = [...new Set([...Object.keys(a.params ?? {}), ...Object.keys(b.params ?? {})])].sort();
  for (const k of keys) {
    const va = JSON.stringify(a.params?.[k] ?? null);
    const vb = JSON.stringify(b.params?.[k] ?? null);
    if (va !== vb) out.push(`${k}: ${va === 'null' ? '(not set)' : va} → ${vb === 'null' ? '(not set)' : vb}`);
  }
  if (JSON.stringify(a.dataSetIds) !== JSON.stringify(b.dataSetIds)) out.push(`Columns used: ${a.dataSetIds.length} → ${b.dataSetIds.length}`);
  return out;
}

const GRAPH_SKIP = new Set(['id', 'name', 'tableId']);

/** Which graph settings differ, by their own names. */
export function graphChanges(a: Graph, b: Graph): string[] {
  const out: string[] = [];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !GRAPH_SKIP.has(k)).sort();
  for (const k of keys) {
    const va = JSON.stringify((a as unknown as Record<string, unknown>)[k] ?? null);
    const vb = JSON.stringify((b as unknown as Record<string, unknown>)[k] ?? null);
    if (va === vb) continue;
    const short = (s: string) => (s.length > 40 ? `${s.slice(0, 37)}…` : s);
    out.push(`${k}: ${short(va)} → ${short(vb)}`);
  }
  return out;
}

function section<T extends Named>(title: string, kindWord: string, a: Record<string, T>, b: Record<string, T>, detail: (x: T, y: T) => string[]): DiffSection {
  const { both, onlyA, onlyB } = matchSheets(a, b);
  const lines: DiffLine[] = [];
  for (const x of onlyB) lines.push({ kind: 'added', text: `New ${kindWord}: ${x.name}` });
  for (const x of onlyA) lines.push({ kind: 'removed', text: `Only on the left: ${x.name}` });
  for (const [x, y] of both) {
    const d = detail(x, y);
    if (x.name !== y.name) d.unshift(`Renamed: ${x.name} → ${y.name}`);
    if (d.length) lines.push({ kind: 'changed', text: y.name, detail: d });
  }
  return { title, lines };
}

export function compareProjects(a: Project, b: Project, left = 'Left', right = 'Right'): ProjectDiff {
  const sections: DiffSection[] = [
    section('Data tables', 'data table', a.tables, b.tables, (x, y) => tableChanges(x, y)),
    section('Results', 'analysis', a.analyses, b.analyses, (x, y) => paramChanges(x, y)),
    section('Graphs', 'graph', a.graphs, b.graphs, (x, y) => graphChanges(x, y)),
    section('Figure pages', 'layout', a.layouts ?? {}, b.layouts ?? {}, (x, y) => (JSON.stringify(x) === JSON.stringify(y) ? [] : ['The page was changed.'])),
    section('Scripts', 'script', a.scripts ?? {}, b.scripts ?? {}, (x, y) => (x.code === y.code ? [] : ['The code was changed.'])),
    section('Project info', 'info sheet', a.infos ?? {}, b.infos ?? {}, (x, y) => (JSON.stringify(x) === JSON.stringify(y) ? [] : ['Notes or constants were changed.'])),
  ];
  const whole: DiffLine[] = [];
  if (a.title !== b.title) whole.push({ kind: 'changed', text: `Title: ${a.title} → ${b.title}` });
  const nA = Object.keys(a.tables).length + Object.keys(a.analyses).length + Object.keys(a.graphs).length;
  const nB = Object.keys(b.tables).length + Object.keys(b.analyses).length + Object.keys(b.graphs).length;
  if (nA !== nB) whole.push({ kind: 'changed', text: `Sheets: ${nA} → ${nB}` });
  if (JSON.stringify(a.numbering ?? {}) !== JSON.stringify(b.numbering ?? {})) whole.push({ kind: 'changed', text: 'Figure and table numbering was changed.' });
  if (whole.length) sections.unshift({ title: 'The project', lines: whole });
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const s of sections) for (const l of s.lines) counts[l.kind]++;
  return { left, right, sections: sections.filter((s) => s.lines.length), counts };
}

export function diffSummary(d: ProjectDiff): string {
  const { added, removed, changed } = d.counts;
  if (!added && !removed && !changed) return 'The two are the same in everything compared here.';
  const bits = [];
  if (added) bits.push(`${added} added`);
  if (removed) bits.push(`${removed} only on the left`);
  if (changed) bits.push(`${changed} changed`);
  return bits.join(', ');
}

export function diffText(d: ProjectDiff): string {
  const out = [`Comparing ${d.left} with ${d.right}`, diffSummary(d), ''];
  for (const s of d.sections) {
    out.push(s.title);
    for (const l of s.lines) {
      out.push(`  ${l.kind === 'added' ? '+' : l.kind === 'removed' ? '-' : '~'} ${l.text}`);
      for (const x of l.detail ?? []) out.push(`      ${x}`);
    }
    out.push('');
  }
  return out.join('\n');
}
