import type { Project, ResultRow } from '../model/types';
import type { ResultState } from '../model/store';
import { numberProject, resolveRefs, settingsOf } from '../model/numbering';
import { formatResult } from '../model/format';
import { interpret } from '../model/interpret';
import { methodsParagraph, analysisChecklist } from '../model/report';
import { summarizeBatch } from '../stats/batch';
import type { DocBlock } from './docx';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const CSS = `body{font:13px/1.45 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:900px;margin:24px auto;padding:0 24px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px;break-after:avoid}
h3{font-size:14px;margin:16px 0 4px;break-after:avoid}.meta{color:#666;margin-bottom:16px}.kind{color:#666;font-weight:normal;font-size:12px}
table{border-collapse:collapse;margin:4px 0 10px;font-size:12px}td,th{border:1px solid #d0d0d0;padding:2px 7px;text-align:right}
th{background:#f3f3f3}td:first-child,th:first-child{text-align:left}tr.sec td{font-weight:600;background:#fafafa}
.fig{margin:8px 0 16px;break-inside:avoid}.fig svg{max-width:100%;height:auto}ul{margin:4px 0 10px;padding-left:20px}
.warn{color:#9a5b00}.ok{color:#256b2a}.toc a{color:#1f5fbf;text-decoration:none}section{break-inside:auto}
@media print{body{margin:0;max-width:none}h2{break-before:auto}}`;

/** Rows of a data table as an HTML table (at most maxRows rows, with a note when cut). */
function tableHtml(t: Project['tables'][string], maxRows = 60): string {
  const xy = t.kind === 'xy' || t.kind === 'survival';
  const subs = (d: (typeof t.dataSets)[number]) => Math.max(1, d.sub.length);
  const head = ['', ...(xy ? [t.xTitle || 'X'] : []), ...t.dataSets.flatMap((d) => (subs(d) > 1 ? Array.from({ length: subs(d) }, (_, r) => `${d.title} ${r + 1}`) : [d.title]))];
  const n = t.rowCount;
  const rows: string[] = [];
  for (let i = 0; i < Math.min(n, maxRows); i++) {
    const cells: string[] = [esc(t.rowTitles?.[i] ?? '')];
    if (xy) cells.push(esc(t.x?.[i] ?? ''));
    for (const d of t.dataSets)
      for (let r = 0; r < subs(d); r++) {
        const v = d.sub[r]?.[i];
        const txt = v ?? (r === 0 ? d.text?.[i] : null) ?? '';
        cells.push(d.excluded.includes(`${r}:${i}`) ? `<i>${esc(txt)}*</i>` : esc(txt));
      }
    rows.push(`<tr><td>${cells.join('</td><td>')}</td></tr>`);
  }
  const more = n > maxRows ? `<p class="meta">Showing the first ${maxRows} of ${n} rows.</p>` : '';
  return `<table><tr><th>${head.map(esc).join('</th><th>')}</th></tr>${rows.join('')}</table>${more}`;
}

function resultRowHtml(r: ResultRow): string {
  const cells = (r.cells ?? []).map((c, j) => (c === null || c === undefined ? '' : esc(formatResult(r, c as never, j) + (j === 0 && r.stars ? ` ${r.stars}` : ''))));
  return `<tr${r.section ? ' class="sec"' : ''}><td>${esc(r.label)}</td>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
}

export interface ReportOptions {
  version: string;
  /** Inline SVG for a graph, or null when it cannot be drawn. */
  graphSvg: (id: string) => string | null;
  date?: Date;
  includeData?: boolean;
}

/** The whole project as one HTML page: data tables, every analysis with its results, notes, methods and checks, then the graphs. */
export function buildReportHtml(p: Project, results: Record<string, ResultState>, o: ReportOptions): string {
  const date = (o.date ?? new Date()).toLocaleString();
  const title = p.title || 'Untitled';
  const parts: string[] = [];
  const toc: string[] = [];
  let k = 0;
  for (const id of p.order) {
    const anchor = `s${k++}`;
    if (p.tables[id]) {
      const t = p.tables[id];
      toc.push(`<li><a href="#${anchor}">${esc(t.name)}</a> <span class="kind">data table</span></li>`);
      parts.push(`<section id="${anchor}"><h2>${esc(t.name)} <span class="kind">data table, ${esc(t.kind)}</span></h2>${p.notes?.[id] ? `<p>${esc(p.notes[id])}</p>` : ''}${o.includeData !== false ? tableHtml(t) : ''}</section>`);
    } else if (p.analyses[id]) {
      const a = p.analyses[id];
      const table = p.tables[a.tableId];
      const res = a.type === 'batchSummary' ? summarizeBatch(p, results, (a.params.ids as string[]) ?? []) : results[id];
      toc.push(`<li><a href="#${anchor}">${esc(a.name)}</a> <span class="kind">results</span></li>`);
      const body: string[] = [`<p class="meta">Data table: ${esc(table?.name ?? '')}</p>`];
      if (res?.status !== 'ok' || !res.result) {
        body.push(`<p class="warn">${res?.status === 'error' ? `This analysis failed: ${esc(res.error)}` : 'Not calculated yet.'}</p>`);
      } else {
        for (const tab of res.result.tabs) {
          if (!tab.rows.length) continue;
          body.push(`<h3>${esc(tab.title)}</h3><table><tr><th>${tab.columns.map(esc).join('</th><th>')}</th></tr>${tab.rows.slice(0, 500).map(resultRowHtml).join('')}</table>`);
          if (tab.rows.length > 500) body.push(`<p class="meta">Showing the first 500 of ${tab.rows.length} rows.</p>`);
        }
        if (a.type !== 'batchSummary') {
          const notes = interpret(a, res.result.values as Record<string, unknown> | undefined);
          if (notes.length) body.push(`<h3>What the results say</h3><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`);
          const checks = analysisChecklist(a, table);
          if (checks.length) body.push(`<h3>Checklist</h3><ul>${checks.map((c) => `<li class="${c.level}">${esc(c.text)}</li>`).join('')}</ul>`);
          body.push(`<h3>Methods</h3><p>${esc(methodsParagraph(a, table, o.version))}</p>`);
        }
      }
      if (p.notes?.[id]) body.push(`<p>${esc(p.notes[id])}</p>`);
      parts.push(`<section id="${anchor}"><h2>${esc(a.name)} <span class="kind">results</span></h2>${body.join('')}</section>`);
    } else if (p.graphs[id]) {
      const g = p.graphs[id];
      toc.push(`<li><a href="#${anchor}">${esc(g.name)}</a> <span class="kind">graph</span></li>`);
      let svg: string | null = null;
      try { svg = o.graphSvg(id); } catch { svg = null; }
      parts.push(`<section id="${anchor}"><h2>${esc(g.name)} <span class="kind">graph</span></h2><div class="fig">${svg ?? '<p class="warn">This graph could not be drawn.</p>'}</div>${p.notes?.[id] ? `<p>${esc(p.notes[id])}</p>` : ''}</section>`);
    }
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)} report</title><style>${CSS}</style></head><body>
<h1>${esc(title)}</h1><div class="meta">Report made by Graph stat ${esc(o.version)} on ${esc(date)}</div>
<h3>Contents</h3><ul class="toc">${toc.join('')}</ul>${parts.join('\n')}</body></html>`;
}

/** The same report as blocks, for the Word writer (0.26). */
export function reportBlocks(
  p: Project,
  results: Record<string, ResultState>,
  o: Omit<ReportOptions, 'graphSvg'> & { graphImage?: (id: string) => { png: Uint8Array; width: number; height: number } | null },
): DocBlock[] {
  const out: DocBlock[] = [];
  const numbers = numberProject(p);
  const numberOn = settingsOf(p).on;
  const labelFor = (id: string) => (numberOn ? numbers.find((i) => i.id === id)?.label ?? null : null);
  const head1 = (id: string, text: string) => {
    const label = labelFor(id);
    return { kind: 'h1' as const, text: label ? `${label}. ${text}` : text };
  };
  const para = (text: string) => ({ kind: 'p' as const, text: numberOn ? resolveRefs(text, numbers) : text });
  const cellsOf = (r: ResultRow) => [r.label + (r.stars ? ` ${r.stars}` : ''), ...(r.cells ?? []).map((c, j) => (c === null || c === undefined ? '' : String(formatResult(r, c as never, j))))];
  for (const id of p.order) {
    if (p.tables[id]) {
      const t = p.tables[id];
      out.push(head1(id, `${t.name} (data table)`));
      if (p.notes?.[id]) out.push(para(p.notes[id]));
      if (o.includeData !== false) {
        const xy = t.kind === 'xy' || t.kind === 'survival';
        const subs = (d: (typeof t.dataSets)[number]) => Math.max(1, d.sub.length);
        const head = ['', ...(xy ? [t.xTitle || 'X'] : []), ...t.dataSets.flatMap((d) => (subs(d) > 1 ? Array.from({ length: subs(d) }, (_, r) => `${d.title} ${r + 1}`) : [d.title]))];
        const max = 60;
        const rows: { cells: string[] }[] = [];
        for (let i = 0; i < Math.min(t.rowCount, max); i++) {
          const cells: string[] = [String(t.rowTitles?.[i] ?? '')];
          if (xy) cells.push(String(t.x?.[i] ?? ''));
          for (const d of t.dataSets)
            for (let r = 0; r < subs(d); r++) {
              const v = d.sub[r]?.[i];
              const txt = v ?? (r === 0 ? d.text?.[i] : null) ?? '';
              cells.push(d.excluded.includes(`${r}:${i}`) ? `${txt}*` : String(txt));
            }
          rows.push({ cells });
        }
        out.push({ kind: 'table', head, rows, note: t.rowCount > max ? `Showing the first ${max} of ${t.rowCount} rows.` : undefined });
      }
    } else if (p.analyses[id]) {
      const a = p.analyses[id];
      const table = p.tables[a.tableId];
      const res = a.type === 'batchSummary' ? summarizeBatch(p, results, (a.params.ids as string[]) ?? []) : results[id];
      out.push(head1(id, `${a.name} (results)`));
      out.push({ kind: 'quiet', text: `Data table: ${table?.name ?? ''}` });
      if (res?.status !== 'ok' || !res.result) {
        out.push({ kind: 'p', text: res?.status === 'error' ? `This analysis failed: ${res.error}` : 'Not calculated yet.' });
      } else {
        for (const tab of res.result.tabs) {
          if (!tab.rows.length) continue;
          out.push({ kind: 'h2', text: tab.title });
          out.push({
            kind: 'table',
            head: tab.columns,
            rows: tab.rows.slice(0, 500).map((r) => ({ cells: cellsOf(r), section: r.section })),
            note: tab.rows.length > 500 ? `Showing the first 500 of ${tab.rows.length} rows.` : undefined,
          });
        }
        if (a.type !== 'batchSummary') {
          const notes = interpret(a, res.result.values as Record<string, unknown> | undefined);
          if (notes.length) {
            out.push({ kind: 'h2', text: 'What the results say' });
            for (const n of notes) out.push({ kind: 'bullet', text: n });
          }
          const checks = analysisChecklist(a, table);
          if (checks.length) {
            out.push({ kind: 'h2', text: 'Checklist' });
            for (const c of checks) out.push({ kind: 'bullet', text: c.text });
          }
          out.push({ kind: 'h2', text: 'Methods' });
          out.push({ kind: 'p', text: methodsParagraph(a, table, o.version) });
        }
      }
      if (p.notes?.[id]) out.push(para(p.notes[id]));
    } else if (p.graphs[id]) {
      const g = p.graphs[id];
      out.push(head1(id, `${g.name} (graph)`));
      let img: { png: Uint8Array; width: number; height: number } | null = null;
      try {
        img = o.graphImage?.(id) ?? null;
      } catch {
        img = null;
      }
      if (img) out.push({ kind: 'image', png: img.png, width: img.width, height: img.height, name: g.name });
      else out.push({ kind: 'p', text: 'This graph could not be drawn.' });
      if (p.notes?.[id]) out.push(para(p.notes[id]));
    }
  }
  return out;
}
