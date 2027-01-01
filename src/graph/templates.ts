// Graph templates (0.20): a whole graph's settings saved under a name and applied to a graph of
// other data. Unlike a style, a template keeps the graph type, axis ranges and titles, size,
// legend and significance-bracket options. It never keeps data or which table is graphed.
import type { DataSetFormat, Graph } from '../model/types';

export interface GraphTemplate {
  id: string;
  name: string;
  /** The kind of table the template was made from: it applies to graphs of the same kind. */
  tableKind: string;
  graph: Partial<Graph>;
  /** Data set formats in plotting order, repeated when a graph has more data sets. */
  formats: Partial<DataSetFormat>[];
  saved: number;
}

const KEY = 'gs.graphTemplates';
const SKIP: (keyof Graph)[] = ['id', 'name', 'tableId', 'dataSetIds', 'formats', 'extraTables', 'drawings', 'pointFormats', 'legendPos', 'waterfallLines', 'bubble', 'forest', 'panels'];
const FORMAT_SKIP: (keyof DataSetFormat)[] = ['legendText'];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function listTemplates(): GraphTemplate[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function store(list: GraphTemplate[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked */
  }
}

export function templateFromGraph(g: Graph, tableKind: string, name: string): GraphTemplate {
  const graph: Partial<Graph> = {};
  for (const k of Object.keys(g) as (keyof Graph)[]) if (!SKIP.includes(k)) (graph as Record<string, unknown>)[k] = clone(g[k]);
  if (graph.stars) graph.stars = { ...graph.stars, analysisId: null, hidden: [] };
  const formats = g.dataSetIds.map((id) => {
    const f = clone(g.formats[id] ?? {}) as Partial<DataSetFormat>;
    for (const k of FORMAT_SKIP) delete f[k];
    return f;
  });
  return { id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, tableKind, graph, formats, saved: Date.now() };
}

/** Save under a name; a template with the same name is replaced. */
export function saveTemplate(t: GraphTemplate): GraphTemplate[] {
  const list = listTemplates().filter((x) => x.name !== t.name);
  list.push(t);
  store(list);
  return list;
}

export function deleteTemplate(id: string): GraphTemplate[] {
  const list = listTemplates().filter((x) => x.id !== id);
  store(list);
  return list;
}

/** Apply a template to a graph (an immer draft or a copy), keeping its data and name. */
export function applyTemplate(g: Graph, t: GraphTemplate) {
  const keep = { id: g.id, name: g.name, tableId: g.tableId, dataSetIds: g.dataSetIds, extraTables: g.extraTables, drawings: g.drawings, stars: g.stars };
  Object.assign(g, clone(t.graph), keep);
  if (t.graph.stars && keep.stars?.analysisId) g.stars = { ...clone(t.graph.stars), analysisId: keep.stars.analysisId, hidden: keep.stars.hidden ?? [] };
  if (t.formats.length)
    g.dataSetIds.forEach((id, i) => {
      g.formats[id] = { ...(g.formats[id] ?? {}), ...clone(t.formats[i % t.formats.length]) } as DataSetFormat;
    });
}
