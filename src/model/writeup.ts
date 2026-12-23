// A draft write-up of the whole project (0.29): Methods, Results and figure captions in prose,
// the way they would be typed into a paper. It is a first draft to edit, not a finished text.
import type { DocBlock } from '../file/docx';
import type { ResultState } from './store';
import type { Analysis, Project } from './types';
import { captionFor, captionForLayout } from './caption';
import { graphTable } from './table';
import { interpret } from './interpret';
import { methodsParagraph } from './report';
import { formatResult } from './format';

export interface WriteupOptions {
  version: string;
  date?: Date;
  /** Leave out the analyses that have not been calculated. */
  skipEmpty?: boolean;
  /** Put a table of the headline numbers under each result. */
  keyNumbers?: boolean;
  /** Put the figure captions in their own section. */
  figures?: boolean;
}

export interface WriteupSection {
  title: string;
  paragraphs: string[];
  /** Lines under a results paragraph: "Label: value". */
  numbers?: string[];
}

function analysisList(p: Project): Analysis[] {
  return p.order.map((id) => p.analyses[id]).filter(Boolean);
}

/** The first few headline rows of a result, as "Label: value" lines. */
function headline(res: ResultState | undefined, max = 6): string[] {
  const tabs = res?.result?.tabs ?? [];
  const out: string[] = [];
  for (const tab of tabs) {
    for (const r of tab.rows) {
      if (r.section || !r.cells?.length) continue;
      const v = r.cells.map((c, j) => (c === null || c === undefined ? '' : String(formatResult(r, c as never, j)))).filter(Boolean).join(', ');
      if (!v) continue;
      out.push(`${r.label}: ${v}`);
      if (out.length >= max) return out;
    }
    if (out.length) break;
  }
  return out;
}

/** The sections of the draft: what was done, what came out, and a caption for every figure. */
export function writeupSections(p: Project, results: Record<string, ResultState>, o: WriteupOptions): WriteupSection[] {
  const out: WriteupSection[] = [];
  const analyses = analysisList(p).filter((a) => a.type !== 'batchSummary');
  const done = analyses.filter((a) => !o.skipEmpty || results[a.id]?.status === 'ok');

  // Methods: the data, then one paragraph for each kind of analysis, said once.
  const tables = p.order.map((id) => p.tables[id]).filter(Boolean);
  const methods: string[] = [];
  if (tables.length) {
    const rows = tables.reduce((a, t) => a + t.rowCount, 0);
    methods.push(
      `Data were held in ${tables.length} table${tables.length === 1 ? '' : 's'} (${tables.map((t) => t.name).join(', ')}), ${rows} row${rows === 1 ? '' : 's'} in all, and analysed in Graph stat ${o.version}.`,
    );
  }
  const said = new Set<string>();
  for (const a of done) {
    const para = methodsParagraph(a, p.tables[a.tableId], o.version);
    if (!para || said.has(para)) continue;
    said.add(para);
    methods.push(para);
  }
  if (methods.length) out.push({ title: 'Methods', paragraphs: methods });

  // Results: the plain-language reading of each analysis, with its headline numbers.
  for (const a of done) {
    const res = results[a.id];
    const table = p.tables[a.tableId];
    const notes = res?.status === 'ok' ? interpret(a, res.result?.values as Record<string, unknown> | undefined) : [];
    const lead = `${a.name}${table ? ` (${table.name})` : ''}.`;
    const body = notes.length ? notes : [res?.status === 'error' ? `This analysis did not run: ${res.error}` : 'This analysis has not been calculated yet.'];
    out.push({
      title: out.some((s) => s.title === 'Results') ? a.name : 'Results',
      paragraphs: out.some((s) => s.title === 'Results') ? body : [lead, ...body],
      numbers: o.keyNumbers === false ? undefined : headline(res),
    });
  }

  // Figures: a caption for every graph and every figure page.
  if (o.figures !== false) {
    const caps: string[] = [];
    let n = 0;
    for (const id of p.order) {
      const g = p.graphs[id];
      if (g) {
        const t = graphTable(p.tables, g);
        if (!t) continue;
        n += 1;
        caps.push(`Figure ${n}. ${captionFor(p, results, g, t)}`);
      }
    }
    for (const l of Object.values(p.layouts ?? {})) {
      const text = captionForLayout(p, results, l);
      if (!text) continue;
      n += 1;
      caps.push(`Figure ${n} (${l.name}). ${text}`);
    }
    if (caps.length) out.push({ title: 'Figure captions', paragraphs: caps });
  }
  return out;
}

/** The draft as Markdown, ready to paste into a manuscript. */
export function writeupMarkdown(p: Project, results: Record<string, ResultState>, o: WriteupOptions): string {
  const date = (o.date ?? new Date()).toLocaleDateString();
  const lines = [`# ${p.title || 'Untitled'}`, '', `*Draft write-up made by Graph stat ${o.version} on ${date}. Check every number and sentence before you use it.*`, ''];
  let lastHead = '';
  for (const s of writeupSections(p, results, o)) {
    if (s.title !== lastHead) {
      lines.push(`## ${s.title}`, '');
      lastHead = s.title;
    }
    s.paragraphs.forEach((t) => lines.push(t, ''));
    (s.numbers ?? []).forEach((t) => lines.push(`- ${t}`));
    if (s.numbers?.length) lines.push('');
  }
  return lines.join('\n');
}

/** The draft as Word blocks, with each graph's picture under its caption where one is given. */
export function writeupBlocks(
  p: Project,
  results: Record<string, ResultState>,
  o: WriteupOptions & { graphImage?: (id: string) => { png: Uint8Array; width: number; height: number } | null },
): DocBlock[] {
  const out: DocBlock[] = [];
  let lastHead = '';
  for (const s of writeupSections(p, results, o)) {
    if (s.title !== lastHead) {
      out.push({ kind: 'h1', text: s.title });
      lastHead = s.title;
    } else out.push({ kind: 'h2', text: s.title });
    s.paragraphs.forEach((t) => out.push({ kind: 'p', text: t }));
    (s.numbers ?? []).forEach((t) => out.push({ kind: 'bullet', text: t }));
  }
  if (o.graphImage) {
    const pics = p.order.map((id) => ({ id, pic: p.graphs[id] ? o.graphImage!(id) : null })).filter((x) => x.pic);
    if (pics.length) {
      out.push({ kind: 'pageBreak' });
      out.push({ kind: 'h1', text: 'Figures' });
      pics.forEach(({ id, pic }, i) => {
        out.push({ kind: 'h2', text: `Figure ${i + 1}. ${p.graphs[id].name}` });
        out.push({ kind: 'image', png: pic!.png, width: pic!.width, height: pic!.height, name: `figure${i + 1}.png` });
      });
    }
  }
  return out;
}
