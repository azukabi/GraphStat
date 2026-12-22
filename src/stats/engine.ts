import { setEngine, setResult, useStore } from '../model/store';
import type { AnalysisResult, Id, Project } from '../model/types';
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
let timer: ReturnType<typeof setTimeout> | null = null;

export function scheduleRecalc(delay = 250) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(recalc, delay);
}

/** Run every analysis again, even when nothing changed (0.20: Analyze > Recalculate All). */
export function recalcAll() {
  lastInputs.clear();
  scheduleRecalc(0);
}

async function recalc() {
  timer = null;
  const { project, engine } = useStore.getState();
  if (engine.status !== 'ready') return;
  for (const a of Object.values(project.analyses)) {
    const table = project.tables[a.tableId];
    if (!table || a.type === 'batchSummary') continue;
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
}

let lastProject: Project | null = null;
useStore.subscribe((s) => {
  if (s.project !== lastProject) {
    lastProject = s.project;
    scheduleRecalc();
  }
});
