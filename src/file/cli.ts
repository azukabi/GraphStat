// Command-line export (0.22): `graph-stat --export project.gstat --out folder --format csv,png`.
// A hidden window opens the project, waits for its analyses, writes every table as CSV and every
// graph in the asked formats, then tells the main process it is done.
import { useStore } from '../model/store';
import type { DataTable } from '../model/types';
import { graphTable } from '../model/table';
import { exportSvg, graphSvg, type ExportFormat } from '../graph/export';
import { openPath } from './io';

const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A table as CSV: row titles, X (XY tables), then every data set's subcolumns. */
export function tableCsv(t: DataTable): string {
  const head: string[] = [];
  const cols: ((r: number) => unknown)[] = [];
  if (t.rowTitles.some((x) => x)) {
    head.push('Row title');
    cols.push((r) => t.rowTitles[r]);
  }
  if (t.x) {
    head.push(t.xTitle || 'X');
    cols.push((r) => t.x![r]);
  }
  for (const ds of t.dataSets) {
    ds.sub.forEach((col, k) => {
      head.push(ds.sub.length > 1 ? `${ds.title} ${k + 1}` : ds.title);
      cols.push((r) => (ds.text?.[r] ?? null) !== null ? ds.text![r] : col[r]);
    });
  }
  const lines = [head.map(cell).join(',')];
  for (let r = 0; r < t.rowCount; r++) lines.push(cols.map((f) => cell(f(r))).join(','));
  return lines.join('\r\n') + '\r\n';
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'sheet';

async function waitForResults(ms: number) {
  const t0 = Date.now();
  for (;;) {
    const s = useStore.getState();
    const busy = s.engine.status === 'loading' || Object.values(s.results).some((r) => r?.status === 'running' || r?.status === 'stale');
    if (!busy || Date.now() - t0 > ms) return !busy;
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function startCli() {
  return window.gs.onCliExport?.(async (job) => {
    try {
      await openPath(job.file);
      const p = useStore.getState().project;
      if (!p.order.length) throw new Error('the project could not be opened or is empty');
      await waitForResults(240000);
      const used = new Set<string>();
      const unique = (base: string, ext: string) => {
        let n = `${safe(base)}.${ext}`;
        for (let i = 2; used.has(n.toLowerCase()); i++) n = `${safe(base)} ${i}.${ext}`;
        used.add(n.toLowerCase());
        return n;
      };
      const enc = new TextEncoder();
      if (job.formats.includes('csv')) for (const t of Object.values(p.tables)) await window.gs.cliWrite(unique(t.name, 'csv'), enc.encode(tableCsv(t)));
      const pics = job.formats.filter((f) => f !== 'csv') as ExportFormat[];
      for (const g of Object.values(p.graphs)) {
        const t = graphTable(p.tables, g);
        if (!t || !pics.length) continue;
        const { svg, width, height } = graphSvg(g, t);
        for (const f of pics) await window.gs.cliWrite(unique(g.name, f), await exportSvg(svg, width, height, { format: f, dpi: job.dpi, transparent: false, color: 'rgb', compression: 'lzw' }));
      }
      window.gs.cliDone?.('');
    } catch (e) {
      window.gs.cliDone?.(`Error: ${(e as Error).message}`);
    }
  });
}
