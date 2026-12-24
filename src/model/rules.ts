// 0.32: rules a column must keep, checked as the data is typed. The allowed range (0.24) is one of
// them; the others are for the mistakes a range cannot catch — a blank where a value is required, a
// subject entered twice, or a word nobody meant to type.
import type { DataSet, DataTable } from './types';
import { isExcluded } from './table';

export interface ColumnRules {
  /** No blanks in the rows the table uses. */
  required?: boolean;
  /** No value may appear twice (an ID column, for instance). */
  unique?: boolean;
  /** The only words this column may hold. Case and spaces around the word are ignored. */
  allowed?: string[];
}

export function hasRules(d: DataSet): boolean {
  const r = d.rules;
  return !!(d.range?.min != null || d.range?.max != null || r?.required || r?.unique || (r?.allowed && r.allowed.length));
}

/** "Male, Female" or one word per line, as a person would type it. */
export function parseAllowed(text: string): string[] {
  return [...new Set(text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
}

export function allowedText(list: string[] | undefined): string {
  return (list ?? []).join(', ');
}

const same = (a: string) => a.trim().toLowerCase();

/** What is in a cell, as text, or null when it is empty. */
export function cellOf(d: DataSet, sub: number, row: number): { num: number | null; text: string | null } {
  const num = d.sub[sub]?.[row] ?? null;
  const text = sub === 0 ? d.text?.[row] ?? null : null;
  return { num, text: text && text.trim() ? text : null };
}

export interface Breach {
  /** `${dataSetId}:${sub}:${row}` — the key the grid marks. */
  key: string;
  column: string;
  row: number;
  why: string;
}

/** Every cell that breaks one of its column's rules, in row order. */
export function breaches(table: DataTable): Breach[] {
  const out: Breach[] = [];
  const rows = table.rowCount;
  for (const d of table.dataSets) {
    if (!hasRules(d)) continue;
    const r = d.rules ?? {};
    const seen = new Map<string, number>();
    for (let sub = 0; sub < d.sub.length; sub++) {
      for (let row = 0; row < rows; row++) {
        if (isExcluded(d, sub, row)) continue;
        const { num, text } = cellOf(d, sub, row);
        const empty = num === null && text === null;
        const key = `${d.id}:${sub}:${row}`;
        const add = (why: string) => out.push({ key, column: d.title, row: row + 1, why });
        if (empty) {
          if (r.required && rowUsed(table, row)) add('this column may not be left blank');
          continue;
        }
        if (num !== null && d.range) {
          if (d.range.min != null && num < d.range.min) add(`below the lowest allowed value (${d.range.min})`);
          else if (d.range.max != null && num > d.range.max) add(`above the highest allowed value (${d.range.max})`);
        }
        if (text !== null && r.allowed?.length && !r.allowed.some((a) => same(a) === same(text))) add(`"${text}" is not one of the allowed words (${r.allowed.join(', ')})`);
        if (r.unique) {
          const v = text !== null ? same(text) : String(num);
          const first = seen.get(v);
          if (first !== undefined) add(`the same value is already in row ${first + 1}`);
          else seen.set(v, row);
        }
      }
    }
  }
  return out.sort((a, b) => a.row - b.row);
}

/** A row the table is really using: one with something in it. */
export function rowUsed(table: DataTable, row: number): boolean {
  if (table.rowTitles?.[row]?.trim()) return true;
  if (table.x?.[row] != null) return true;
  return table.dataSets.some((d) => d.sub.some((col) => col[row] != null) || (d.text?.[row] ?? '').trim() !== '');
}

/** The keys of every cell to mark in the grid, with the reason for the tooltip. */
export function breachMap(table: DataTable): Map<string, string> {
  const m = new Map<string, string>();
  for (const b of breaches(table)) if (!m.has(b.key)) m.set(b.key, b.why);
  return m;
}

/** One line per column, for Project Check and the Check Data dialog. */
export function ruleSummary(table: DataTable): string[] {
  const all = breaches(table);
  const byColumn = new Map<string, Breach[]>();
  for (const b of all) byColumn.set(b.column, [...(byColumn.get(b.column) ?? []), b]);
  return [...byColumn].map(([column, list]) => {
    const first = list.slice(0, 3).map((b) => `row ${b.row} (${b.why})`).join(', ');
    return `${column}: ${list.length} cell${list.length === 1 ? '' : 's'} break the rules — ${first}${list.length > 3 ? `, and ${list.length - 3} more` : ''}.`;
  });
}

/** What the rules on a column say, in a few words. */
export function rulesText(d: DataSet): string {
  const bits: string[] = [];
  if (d.range?.min != null && d.range?.max != null) bits.push(`${d.range.min} to ${d.range.max}`);
  else if (d.range?.min != null) bits.push(`at least ${d.range.min}`);
  else if (d.range?.max != null) bits.push(`at most ${d.range.max}`);
  if (d.rules?.required) bits.push('no blanks');
  if (d.rules?.unique) bits.push('no repeats');
  if (d.rules?.allowed?.length) bits.push(`one of: ${d.rules.allowed.join(', ')}`);
  return bits.join('; ');
}
