// Saved analysis methods and project templates (0.13).
// A method remembers what was done to one data table: its analyses and graphs, with data sets
// referred to by position (first, second…), so it can be applied to another table of the same kind.
import type { Analysis, AnalysisType, DataTable, Drawing, Graph, Id, Project } from './types';
import { edit, setActive, useStore } from './store';
import { newId } from './ids';
import { analysisDef } from './analyses';

export interface MethodGraph {
  graph: Omit<Graph, 'id' | 'tableId' | 'dataSetIds' | 'formats' | 'pointFormats' | 'extraTables' | 'stars' | 'drawings'> & { stars?: Graph['stars'] };
  sets: number[];
  formats: (Graph['formats'][string] | null)[];
  /** Index into the method's analyses of the analysis whose comparisons are drawn. */
  starsFrom?: number;
  drawings?: (Drawing & { liveFrom?: number })[];
}

export interface Method {
  kind: 'graph-stat-method';
  version: 1;
  name: string;
  tableKind: DataTable['kind'];
  yFormat: DataTable['yFormat'];
  analyses: { type: AnalysisType; name: string; params: Record<string, unknown>; sets: number[] }[];
  graphs: MethodGraph[];
}

/** Capture the analyses and graphs of a data table. */
export function methodFromTable(p: Project, tableId: Id, name: string): Method {
  const t = p.tables[tableId];
  const index = (id: Id) => t.dataSets.findIndex((d) => d.id === id);
  const analyses = p.order.map((id) => p.analyses[id]).filter((a): a is Analysis => !!a && a.tableId === tableId);
  const aIndex = new Map(analyses.map((a, i) => [a.id, i]));
  const graphs = p.order.map((id) => p.graphs[id]).filter((g): g is Graph => !!g && g.tableId === tableId);
  return {
    kind: 'graph-stat-method',
    version: 1,
    name,
    tableKind: t.kind,
    yFormat: t.yFormat,
    analyses: analyses.map((a) => ({ type: a.type, name: a.name, params: structuredClone(a.params), sets: a.dataSetIds.map(index).filter((i) => i >= 0) })),
    graphs: graphs.map((g) => {
      const { id: _id, tableId: _t, dataSetIds, formats, pointFormats: _pf, extraTables: _x, stars, drawings, ...rest } = structuredClone(g);
      const sets = dataSetIds.map(index).filter((i) => i >= 0);
      const starsFrom = stars?.analysisId ? aIndex.get(stars.analysisId) : undefined;
      return {
        graph: { ...rest, stars: stars ? { ...stars, analysisId: null } : undefined },
        sets,
        formats: dataSetIds.filter((id) => index(id) >= 0).map((id) => formats[id] ?? null),
        starsFrom,
        drawings: drawings?.map((d) => (d.live ? { ...d, liveFrom: aIndex.get(d.live.analysisId) } : d)),
      };
    }),
  };
}

/** Make the method's analyses and graphs for another table. Data sets the table does not have are left out. */
export function applyMethod(m: Method, tableId: Id): { analyses: number; graphs: number } {
  const p = useStore.getState().project;
  const t = p.tables[tableId];
  const setId = (i: number) => t.dataSets[i]?.id;
  const ids = m.analyses.map(() => newId());
  const names = new Set([...Object.values(p.analyses), ...Object.values(p.graphs)].map((x) => x.name));
  const unique = (base: string) => {
    let n = base;
    for (let i = 2; names.has(n); i++) n = `${base} ${i}`;
    names.add(n);
    return n;
  };
  let nA = 0;
  let nG = 0;
  let firstGraph: Id | null = null;
  edit(`Apply method ${m.name}`, (d) => {
    m.analyses.forEach((a, i) => {
      const sets = a.sets.map(setId).filter((x): x is Id => !!x);
      const def = analysisDef(a.type);
      if (def.minSets > 0 && sets.length < def.minSets) return;
      d.analyses[ids[i]] = { id: ids[i], name: unique(a.name.replace(/ of .*$/, '') + ` of ${t.name}`), type: a.type, tableId, dataSetIds: sets, params: structuredClone(a.params) };
      d.order.push(ids[i]);
      nA++;
    });
    for (const mg of m.graphs) {
      const sets = mg.sets.map(setId).filter((x): x is Id => !!x);
      if (!sets.length) continue;
      const gid = newId();
      const formats: Graph['formats'] = {};
      sets.forEach((sid, k) => {
        const f = mg.formats[k];
        if (f) formats[sid] = structuredClone(f);
      });
      const made = (i: number | undefined) => (i !== undefined && d.analyses[ids[i]] ? ids[i] : null);
      const g: Graph = {
        ...structuredClone(mg.graph),
        id: gid,
        tableId,
        name: unique(t.name),
        title: mg.graph.title === mg.graph.name ? t.name : mg.graph.title,
        dataSetIds: sets,
        formats,
        stars: mg.graph.stars ? { ...mg.graph.stars, analysisId: made(mg.starsFrom) } : undefined,
        drawings: mg.drawings
          ?.map(({ liveFrom, ...dr }) => (dr.live ? (made(liveFrom) ? { ...dr, id: newId(), live: { ...dr.live, analysisId: made(liveFrom)! } } : null) : { ...dr, id: newId() }))
          .filter((x): x is Drawing => !!x),
      };
      d.graphs[gid] = g;
      d.order.push(gid);
      firstGraph ??= gid;
      nG++;
    }
  });
  if (firstGraph) setActive(firstGraph);
  return { analyses: nA, graphs: nG };
}

/** A copy of a project for a template: new id, and with keepData false every value cleared. */
export function templateProject(p: Project, keepData: boolean): Project {
  const c = structuredClone(p);
  if (!keepData)
    for (const t of Object.values(c.tables)) {
      for (const ds of t.dataSets) {
        ds.sub = ds.sub.map((col) => col.map(() => null));
        if (ds.text) ds.text = ds.text.map(() => null);
        ds.excluded = [];
      }
      if (t.x) t.x = t.x.map(() => null);
    }
  return c;
}
