import type { DataTable, Graph } from './types';

/** The unit at the end of a column title: "Height (cm)" or "Dose [mg/kg]" gives "cm" or "mg/kg". */
export function unitOf(title: string | undefined): string {
  const m = (title ?? '').trim().match(/(?:\(([^()]+)\)|\[([^[\]]+)\])$/);
  return (m?.[1] ?? m?.[2] ?? '').trim();
}

/** The column title without its unit. */
export function stripUnit(title: string): string {
  return title.replace(/\s*(?:\([^()]+\)|\[[^[\]]+\])\s*$/, '').trim();
}

/** Table kinds whose Y axis shows the data sets' values. */
const Y_KINDS = new Set<DataTable['kind']>(['column', 'grouped', 'nested', 'xy']);

/**
 * The Y axis title made from the column titles (0.24). One data set: its title.
 * Several data sets that share one unit: "Value (unit)". Otherwise the plain fallback.
 */
export function autoYTitle(table: DataTable, ids?: string[]): string {
  const base = table.kind === 'xy' ? 'Y' : 'Value';
  if (!Y_KINDS.has(table.kind)) return base;
  const sets = table.dataSets.filter((d) => !ids || ids.includes(d.id));
  if (!sets.length) return base;
  if (table.kind === 'xy' && sets.length === 1) return sets[0].title || base;
  const units = new Set(sets.map((d) => unitOf(d.title)));
  if (units.size === 1) {
    const u = [...units][0];
    if (u) return `${base} (${u})`;
  }
  return base;
}

/**
 * Keeps an automatic Y title in step with the column titles. A title the user typed
 * (one that differs from the last automatic one) is never touched.
 */
export function syncAutoTitles(graphs: Record<string, Graph>, tables: Record<string, DataTable>) {
  for (const g of Object.values(graphs)) {
    if (g.y?.autoTitle === undefined || g.y.title !== g.y.autoTitle) continue;
    const t = tables[g.tableId];
    if (!t) continue;
    const next = autoYTitle(t, g.dataSetIds);
    if (next !== g.y.title) {
      g.y.title = next;
      g.y.autoTitle = next;
    }
  }
}
