import { setEngine, setResult, useStore } from '../model/store';
import type { Analysis, AnalysisResult, DataTable, Id, Project } from '../model/types';
import { applyFilter } from '../model/filters';
import { analysisInput } from '../model/table';

type Pending = { resolve: (r: AnalysisResult) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();
export let engineVersions: Record<string, string> = {};

export function startEngine() {
  if (worker) return;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.kind === 'ready') {
      engineVersions = m.versions;
      setEngine({ status: 'ready' });
      scheduleRecalc(0);
    } else if (m.kind === 'failed') {
      setEngine({ status: 'error', message: m.error });
    } else if (m.kind === 'result') {
      pending.get(m.id)?.resolve(m.result);
      pending.delete(m.id);
    } else if (m.kind === 'error') {
      pending.get(m.id)?.reject(new Error(m.error));
      pending.delete(m.id);
    }
  };
  worker.onerror = (e) => setEngine({ status: 'error', message: e.message });
  worker.postMessage({ kind: 'init' });
}

/** Run one calculation outside the project, for tools such as the power calculator. */
export function runOnce(type: string, data: unknown, params: unknown): Promise<AnalysisResult> {
  if (!worker) return Promise.reject(new Error('The statistics engine is not running.'));
  return run(type, data, params);
}

function run(type: string, data: unknown, params: unknown): Promise<AnalysisResult> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ kind: 'run', id, type, data, params });
  });
}

// ---------- live recalculation ----------
// Each analysis remembers the exact inputs it last ran on. When the table or
// the parameters change (including by undo), it runs again.
const lastInputs = new Map<Id, string>();
// 0.28: on a very large table, building the input and writing it out as a string costs real time,
// and it was done on every change anywhere in the project. The project is never changed in place,
// so a table object that is the same object cannot hold different numbers: when the table, the
// chosen data sets and the parameters are all the same objects as last time, the work is skipped.
const lastSeen = new Map<Id, { table: unknown; params: unknown; sets: Id[] }>();
let timer: ReturnType<typeof setTimeout> | null = null;

function unchanged(a: Analysis, table: DataTable): boolean {
  const seen = lastSeen.get(a.id);
  return (
    !!seen &&
    seen.table === table &&
    seen.params === a.params &&
    seen.sets.length === a.dataSetIds.length &&
    seen.sets.every((id, i) => id === a.dataSetIds[i])
  );
}

export function scheduleRecalc(delay = 250) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(recalc, delay);
}

/** Run every analysis again, even when nothing changed (0.20: Analyze > Recalculate All). */
export function recalcAll() {
  lastInputs.clear();
  lastSeen.clear();
  scheduleRecalc(0);
}

/** The exact inputs an analysis would run on: the same string the live recalculation compares. */
export function analysisKey(table: DataTable, a: Analysis): string {
  return JSON.stringify([a.type, analysisInput(table, a.dataSetIds), a.params]);
}

/** Results read from a saved project: they stand until their inputs change (0.26). */
export function seedResults(keys: Record<Id, string>) {
  for (const [id, key] of Object.entries(keys)) lastInputs.set(id, key);
}

async function recalc() {
  timer = null;
  const { project, engine } = useStore.getState();
  if (engine.status !== 'ready') return;
  // 0.23: what the user is looking at is computed first, so big projects feel ready sooner:
  // the active results sheet, then analyses of the active table or graph, then the rest.
  const active = useStore.getState().active;
  const focusTable = active ? project.tables[active]?.id ?? project.graphs[active]?.tableId ?? project.analyses[active]?.tableId : undefined;
  const rank = (id: string, tableId: string) => (id === active ? 0 : tableId === focusTable ? 1 : 2);
  const list = Object.values(project.analyses).sort((x, y) => rank(x.id, x.tableId) - rank(y.id, y.tableId));
  for (const a of list) {
    const base = project.tables[a.tableId];
    const table = base ? applyFilter(base, a.filter) : base;
    if (!table || a.type === 'batchSummary') continue;
    if (unchanged(a, table) && useStore.getState().results[a.id]?.status !== 'stale') continue;
    lastSeen.set(a.id, { table, params: a.params, sets: a.dataSetIds });
    const data = analysisInput(table, a.dataSetIds);
    const key = JSON.stringify([a.type, data, a.params]);
    if (lastInputs.get(a.id) === key && useStore.getState().results[a.id]?.status !== 'stale') continue;
    lastInputs.set(a.id, key);
    const prev = useStore.getState().results[a.id];
    setResult(a.id, { ...prev, status: 'running' });
    try {
      const result = await run(a.type, data, a.params);
      if (lastInputs.get(a.id) === key) setResult(a.id, { status: 'ok', result });
    } catch (err) {
      if (lastInputs.get(a.id) === key) setResult(a.id, { status: 'error', error: (err as Error).message });
    }
  }
}

export function forgetResults() {
  lastInputs.clear();
  lastSeen.clear();
}

let lastProject: Project | null = null;
useStore.subscribe((s) => {
  if (s.project !== lastProject) {
    lastProject = s.project;
    scheduleRecalc();
  }
});
