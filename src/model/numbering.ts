// 0.31: figure and table numbers that follow the project. The numbers come from the order of the
// sheets in the Navigator, so moving a graph renumbers everything after it, and a reference written
// as [fig:Wound closure] in a note or a caption always resolves to the right number.
import type { Project } from './types';

export type NumberKind = 'figure' | 'table';

export interface NumberingSettings {
  /** What counts as a figure: the graphs, the figure pages, or both. */
  figures: 'graphs' | 'layouts' | 'both';
  /** What counts as a table: the results sheets, the data tables, or both. */
  tables: 'results' | 'data' | 'both';
  figureWord: string;
  tableWord: string;
  figureStart: number;
  tableStart: number;
  /** Off by default: nothing is numbered until this is turned on. */
  on: boolean;
}

export const DEFAULT_NUMBERING: NumberingSettings = {
  figures: 'both',
  tables: 'results',
  figureWord: 'Figure',
  tableWord: 'Table',
  figureStart: 1,
  tableStart: 1,
  on: false,
};

export interface NumberedItem {
  id: string;
  name: string;
  kind: NumberKind;
  number: number;
  /** What the reader sees: "Figure 2". */
  label: string;
}

export function settingsOf(project: Project): NumberingSettings {
  return { ...DEFAULT_NUMBERING, ...(project.numbering ?? {}) };
}

/** Every numbered sheet, in Navigator order. */
export function numberProject(project: Project, settings?: NumberingSettings): NumberedItem[] {
  const s = settings ?? settingsOf(project);
  const out: NumberedItem[] = [];
  let fig = s.figureStart;
  let tab = s.tableStart;
  for (const id of project.order) {
    const graph = project.graphs[id];
    const layout = project.layouts?.[id];
    const analysis = project.analyses[id];
    const data = project.tables[id];
    const isFigure = (graph && s.figures !== 'layouts') || (layout && s.figures !== 'graphs');
    const isTable = (analysis && s.tables !== 'data') || (data && s.tables !== 'results');
    if (isFigure) {
      const name = graph?.name ?? layout?.name ?? '';
      out.push({ id, name, kind: 'figure', number: fig, label: `${s.figureWord} ${fig}` });
      fig += 1;
    } else if (isTable) {
      const name = analysis?.name ?? data?.name ?? '';
      out.push({ id, name, kind: 'table', number: tab, label: `${s.tableWord} ${tab}` });
      tab += 1;
    }
  }
  return out;
}

/** The label for one sheet, or null when it is not numbered (or numbering is off). */
export function labelOf(project: Project, id: string, settings?: NumberingSettings): string | null {
  const s = settings ?? settingsOf(project);
  if (!s.on) return null;
  return numberProject(project, s).find((i) => i.id === id)?.label ?? null;
}

const REF = /\[(fig|figure|tab|table):([^\]]+)\]/gi;

/**
 * Replace references written as [fig:Wound closure] or [table:One-way ANOVA] with their numbers.
 * A name that matches no sheet is left as it was, so a typo is visible rather than silently wrong.
 */
export function resolveRefs(text: string, items: NumberedItem[]): string {
  if (!text) return text;
  return text.replace(REF, (whole, kind: string, name: string) => {
    const want: NumberKind = kind.toLowerCase().startsWith('f') ? 'figure' : 'table';
    const wanted = name.trim().toLowerCase();
    const hit = items.find((i) => i.kind === want && i.name.trim().toLowerCase() === wanted)
      ?? items.find((i) => i.kind === want && i.name.trim().toLowerCase().startsWith(wanted));
    return hit ? hit.label : whole;
  });
}

/** Every reference in a piece of text that points at nothing. */
export function danglingRefs(text: string, items: NumberedItem[]): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(REF)) if (resolveRefs(m[0], items) === m[0]) out.push(m[0]);
  return out;
}

/** The caption with its number in front, without doubling one that is already there. */
export function numbered(caption: string, label: string | null): string {
  if (!label) return caption;
  const trimmed = caption.trimStart();
  if (trimmed.toLowerCase().startsWith(label.toLowerCase())) return caption;
  return `${label}. ${trimmed}`;
}

/** A plain list of the numbers, to paste into a manuscript or a covering note. */
export function numberingText(items: NumberedItem[]): string {
  return items.map((i) => `${i.label}\t${i.name}`).join('\n');
}
