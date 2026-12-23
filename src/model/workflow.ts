// 0.28: record a whole workflow and run it again on new data.
//
// A workflow is the ordered list of what was done to one data table: every analysis with the
// settings it was run with, and the graphs made from it. It keeps columns by their place in the
// table, not by their id, so the same work can be repeated on next week's results.
import type { AnalysisType, DataTable, Graph, Id, Project } from './types';

export interface WorkflowStep {
  type: AnalysisType;
  /** The name it had when it was recorded, so the list reads like the work. */
  name: string;
  /** Columns by their place in the table. */
  columns: number[];
  params: Record<string, unknown>;
}

export interface WorkflowGraph {
  type: Graph['type'];
  columns: number[];
  title: string;
  /** The look of the graph, without anything that names a data set. */
  look: Partial<Graph>;
}

export interface Workflow {
  id: string;
  name: string;
  /** The kind of data table it was recorded from: it can only be replayed on that kind. */
  kind: DataTable['kind'];
  /** How many columns the table had, as a warning when the new table is narrower. */
  columns: number;
  created: number;
  steps: WorkflowStep[];
  graphs: WorkflowGraph[];
}

const LOOK_KEYS: (keyof Graph)[] = ['colorScheme', 'font', 'titleSize', 'showTitle', 'error', 'center', 'plotWidth', 'x', 'y', 'showLegend'];

function lookOf(g: Graph): Partial<Graph> {
  const out: Record<string, unknown> = {};
  for (const k of LOOK_KEYS) if (g[k] !== undefined) out[k] = JSON.parse(JSON.stringify(g[k]));
  return out as Partial<Graph>;
}

/** Everything done to one data table, in the order it was done. */
export function recordWorkflow(project: Project, tableId: Id, name: string): Workflow | null {
  const table = project.tables[tableId];
  if (!table) return null;
  const place = new Map(table.dataSets.map((d, i) => [d.id, i]));
  const cols = (ids: Id[]) => ids.map((id) => place.get(id)).filter((i): i is number => i !== undefined);
  const steps: WorkflowStep[] = [];
  const graphs: WorkflowGraph[] = [];
  for (const id of project.order) {
    const a = project.analyses[id];
    if (a && a.tableId === tableId) {
      steps.push({ type: a.type, name: a.name, columns: cols(a.dataSetIds), params: JSON.parse(JSON.stringify(a.params ?? {})) });
      continue;
    }
    const g = project.graphs[id];
    if (g && g.tableId === tableId) graphs.push({ type: g.type, columns: cols(g.dataSetIds), title: g.title ?? '', look: lookOf(g) });
  }
  return {
    id: `wf${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || table.name,
    kind: table.kind,
    columns: table.dataSets.length,
    created: Date.now(),
    steps,
    graphs,
  };
}

/** What a workflow will do, in one line. */
export function workflowSummary(w: Workflow): string {
  const a = `${w.steps.length} ${w.steps.length === 1 ? 'analysis' : 'analyses'}`;
  const g = `${w.graphs.length} graph${w.graphs.length === 1 ? '' : 's'}`;
  return `${a}, ${g}, from a ${w.kind} table of ${w.columns} column${w.columns === 1 ? '' : 's'}`;
}

export interface Plan {
  steps: { type: AnalysisType; dataSetIds: Id[]; params: Record<string, unknown> }[];
  graphs: { type: Graph['type']; dataSetIds: Id[]; title: string; look: Partial<Graph> }[];
  /** What could not be done, in plain words. */
  warnings: string[];
}

/** The workflow turned into steps for one table: columns are matched by their place. */
export function planFor(w: Workflow, table: DataTable): Plan {
  const warnings: string[] = [];
  if (table.kind !== w.kind) return { steps: [], graphs: [], warnings: [`“${table.name}” is a ${table.kind} table and the workflow was recorded on a ${w.kind} table.`] };
  const ids = table.dataSets.map((d) => d.id);
  const pick = (columns: number[]) => {
    const got = columns.map((i) => ids[i]).filter((x): x is Id => !!x);
    return got.length ? got : ids;
  };
  if (table.dataSets.length < w.columns) warnings.push(`“${table.name}” has ${table.dataSets.length} columns and the workflow was recorded on ${w.columns}: the missing ones are left out.`);
  return {
    steps: w.steps.map((s) => ({ type: s.type, dataSetIds: pick(s.columns), params: JSON.parse(JSON.stringify(s.params)) })),
    graphs: w.graphs.map((g) => ({ type: g.type, dataSetIds: pick(g.columns), title: g.title, look: JSON.parse(JSON.stringify(g.look)) })),
    warnings,
  };
}

const KEY = 'gs.workflows';

export function loadWorkflows(): Workflow[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as Workflow[]).filter((w) => w && typeof w.id === 'string' && Array.isArray(w.steps)) : [];
  } catch {
    return [];
  }
}

export function saveWorkflow(w: Workflow): Workflow[] {
  const all = loadWorkflows().filter((x) => x.id !== w.id && x.name !== w.name);
  const next = [w, ...all].slice(0, 40);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* a full store is not worth an error here */
  }
  return next;
}

export function deleteWorkflow(id: string): Workflow[] {
  const next = loadWorkflows().filter((x) => x.id !== id);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}
