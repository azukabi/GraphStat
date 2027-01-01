// Linked data files (0.15): a table remembers the file it came from and imports it again when the file changes.
import { edit, showToast, useStore } from '../model/store';
import type { DataTable, Id } from '../model/types';
import { gridToColumns, readImportFile } from './importData';
import { makeDataSet } from '../model/table';

let watched = '';

/** Re-import one linked table from its file. */
export async function reimport(tableId: Id, quiet = false) {
  const t = useStore.getState().project.tables[tableId];
  if (!t?.link) return;
  const link = t.link;
  try {
    const f = await window.gs.linkRead(link.path);
    const file = readImportFile(f.name, f.bytes);
    const sheet = file.sheets.find((s) => s.name === link.sheet) ?? file.sheets[0];
    const res = gridToColumns(sheet.grid, link.plan);
    edit(`Re-import ${f.name}`, (p) => {
      const tb = p.tables[tableId] as DataTable | undefined;
      if (!tb) return;
      const rows = Math.max(0, ...res.columns.map((c) => c.length));
      res.columns.forEach((vals, i) => {
        let ds = tb.dataSets[i];
        if (!ds) {
          ds = makeDataSet(i, tb.yFormat, rows, res.titles[i]);
          tb.dataSets.push(ds);
          for (const g of Object.values(p.graphs)) if (g.tableId === tableId && !g.dataSetIds.includes(ds.id)) g.dataSetIds.push(ds.id);
          for (const a of Object.values(p.analyses)) if (a.tableId === tableId && !a.dataSetIds.includes(ds.id)) a.dataSetIds.push(ds.id);
        }
        ds.title = res.titles[i];
        ds.sub = [Array.from({ length: rows }, (_, r) => vals[r] ?? null)];
        ds.excluded = [];
      });
      // Columns the file no longer has are emptied, not deleted, so graphs and analyses keep their links.
      for (let i = res.columns.length; i < tb.dataSets.length; i++) tb.dataSets[i].sub = tb.dataSets[i].sub.map(() => []);
      tb.rowCount = rows;
      tb.rowTitles = Array.from({ length: rows }, (_, r) => res.rowTitles[r] ?? null);
      if (tb.link) tb.link.updated = Date.now();
    });
    if (!quiet) showToast(`Updated "${t.name}" from ${f.name}.`);
  } catch (e) {
    showToast(`Could not re-import "${t.name}": ${(e as Error).message}`, 'error');
  }
}

/** Keep the main process watching exactly the files that tables link to. */
export function startLinks() {
  const sync = () => {
    const paths = [...new Set(Object.values(useStore.getState().project.tables).map((t) => t.link?.path).filter((p): p is string => !!p))].sort();
    const key = paths.join('\n');
    if (key === watched) return;
    watched = key;
    window.gs.linkWatch?.(paths);
  };
  sync();
  const unsub = useStore.subscribe(sync);
  const off = window.gs.onLinkChanged?.((path) => {
    for (const t of Object.values(useStore.getState().project.tables)) if (t.link?.path === path) reimport(t.id);
  });
  return () => {
    unsub();
    off?.();
  };
}
