import type { Graph, Project } from '../model/types';
import type { ResultState } from '../model/store';
import type { FitCurve } from './XYGraph';

/** Fitted curves from regression analyses of this graph's table, matched to data sets. */
export function graphCurves(project: Project, results: Record<string, ResultState | undefined>, graph: Graph): FitCurve[] {
  const table = project.tables[graph.tableId];
  if (!table || table.kind !== 'xy') return [];
  const out: FitCurve[] = [];
  for (const a of Object.values(project.analyses)) {
    if (a.tableId !== graph.tableId || (a.type !== 'linreg' && a.type !== 'nonlin')) continue;
    const curves = results[a.id]?.result?.values?.curves as { x: number[]; y: number[]; lo?: number[]; hi?: number[]; plo?: number[]; phi?: number[] }[] | undefined;
    if (!Array.isArray(curves)) continue;
    const ids = a.dataSetIds.filter((id) => table.dataSets.some((d) => d.id === id));
    curves.forEach((c, i) => {
      if (c && ids[i] && Array.isArray(c.x) && Array.isArray(c.y)) out.push({ dataSetId: ids[i], x: c.x, y: c.y, lo: c.lo, hi: c.hi, plo: c.plo, phi: c.phi });
    });
  }
  return out;
}
