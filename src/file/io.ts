import { migrateAnalysis } from '../model/analyses';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { AnalysisResult, Project } from '../model/types';
import type { ResultState } from '../model/store';
import { loadProject, markSaved, openDialog, showToast, useStore } from '../model/store';
import { readPrism, readPzfxBytes } from './prismFiles';
import { analysisKey, forgetResults } from '../stats/engine';
import { onPrefs, prefs } from '../model/prefs';

const MAGIC = 'graph-stat-project';

/** A result is only worth saving when it is this small; a few huge ones would slow the save down. */
const CACHE_ONE = 400_000;
const CACHE_ALL = 12_000_000;

/**
 * The results as they stand, with the inputs they were computed from (0.26). Opening the project
 * shows them at once, and only the analyses whose data or settings changed are run again.
 */
function resultCache(project: Project, results: Record<string, ResultState>): string | null {
  const out: Record<string, { key: string; result: unknown }> = {};
  let total = 0;
  for (const a of Object.values(project.analyses)) {
    const r = results[a.id];
    const table = project.tables[a.tableId];
    if (!table || a.type === 'batchSummary' || r?.status !== 'ok' || !r.result) continue;
    const text = JSON.stringify(r.result);
    if (text.length > CACHE_ONE || total + text.length > CACHE_ALL) continue;
    total += text.length;
    out[a.id] = { key: analysisKey(table, a), result: r.result };
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

export function serialize(project: Project, results?: Record<string, ResultState>): Uint8Array {
  const manifest = { kind: MAGIC, formatVersion: project.formatVersion, savedAt: new Date().toISOString() };
  const cache = results ? resultCache(project, results) : null;
  return zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'project.json': strToU8(JSON.stringify(project)),
    ...(cache ? { 'results.json': strToU8(cache) } : {}),
  });
}

/** The saved results of a project file, if it has any. */
export function savedResults(bytes: Uint8Array): Record<string, { key: string; result: AnalysisResult }> {
  try {
    const files = unzipSync(bytes);
    return files['results.json'] ? JSON.parse(strFromU8(files['results.json'])) : {};
  } catch {
    return {};
  }
}

export function deserialize(bytes: Uint8Array): Project {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This is not a Graph stat project file.');
  }
  const manifest = files['manifest.json'] && JSON.parse(strFromU8(files['manifest.json']));
  if (!manifest || manifest.kind !== MAGIC) throw new Error('This is not a Graph stat project file.');
  if (manifest.formatVersion > 1) throw new Error('This project was saved by a newer version of Graph stat. Please update the app.');
  const project = JSON.parse(strFromU8(files['project.json'])) as Project;
  for (const a of Object.values(project.analyses ?? {})) migrateAnalysis(a);
  return migrate(project);
}

function migrate(p: Project): Project {
  // Version 1 is the first format. Later versions add a step here per format change.
  for (const g of Object.values(p.graphs ?? {})) {
    if (g.schema === undefined) {
      // Before 0.5, box plots, violins and floating bars never showed the points.
      if (['box', 'violin', 'floating'].includes(g.type)) for (const f of Object.values(g.formats)) f.showSymbols = false;
      g.schema = 5;
    }
  }
  return p;
}

function titleFromPath(p: string): string {
  const name = p.split(/[\\/]/).pop() || p;
  return name.replace(/\.gstat$/i, '');
}

/** Read a Prism .prism or .pzfx file and show the import dialog for its tables. */
export function importPrismBytes(name: string, bytes: Uint8Array) {
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b; // 'PK': a zip, whatever the extension says
  const data = zipped ? readPrism(bytes) : readPzfxBytes(bytes);
  if (!data.tables.length) throw new Error(`No data tables with values were found in ${name}.`);
  openDialog({ kind: 'prismImport', fileName: name, data });
}

export async function openPath(path: string) {
  try {
    const bytes = await window.gs.readFile(path);
    const project = deserialize(bytes);
    project.title = titleFromPath(path);
    forgetResults();
    loadProject(project, path, savedResults(bytes));
  } catch (e) {
    showToast(`Could not open the project: ${(e as Error).message}`, 'error');
  }
}

/** File > Open: a Graph stat project replaces the open one (after asking to save). */
export async function openWithDialog(guard: () => Promise<boolean> = async () => true) {
  const p = await window.gs.openDialog();
  if (!p) return;
  if (!(await guard())) return;
  await openPath(p);
}

export async function save(asNew = false): Promise<boolean> {
  const { project, filePath } = useStore.getState();
  let target = asNew ? null : filePath;
  if (!target) {
    target = await window.gs.saveDialog(`${project.title || 'Untitled'}.gstat`);
    if (!target) return false;
  }
  try {
    const title = titleFromPath(target);
    const toSave = { ...project, title };
    await window.gs.writeFile(target, serialize(toSave, useStore.getState().results));
    useStore.setState((s) => ({ project: { ...s.project, title } }));
    markSaved(target);
    await window.gs.autosaveClear(project.id);
    showToast(`Saved ${title}`);
    return true;
  } catch (e) {
    showToast(`Could not save: ${(e as Error).message}`, 'error');
    return false;
  }
}

// ---------- autosave ----------
let autosaveTimer: ReturnType<typeof setInterval> | null = null;

export function startAutosave() {
  if (autosaveTimer) clearInterval(autosaveTimer);
  autosaveTimer = null;
  if (!autosaveHooked) {
    autosaveHooked = true;
    onPrefs(() => startAutosave());
  }
  const sec = prefs().autosaveSec;
  if (!sec) return;
  autosaveTimer = setInterval(async () => {
    const { project, dirty } = useStore.getState();
    if (!dirty || project.order.length === 0) return;
    try {
      await window.gs.autosaveWrite(project.id, serialize(project, useStore.getState().results));
    } catch {
      /* a failed autosave must never interrupt work */
    }
  }, Math.max(10, sec) * 1000);
}
let autosaveHooked = false;

export async function recoverable(): Promise<{ id: string; mtime: number } | null> {
  const list = await window.gs.autosaveList();
  return list[0] ?? null;
}

export async function recover(id: string) {
  const bytes = await window.gs.autosaveRead(id);
  const project = deserialize(bytes);
  forgetResults();
  loadProject(project, null, savedResults(bytes));
  useStore.setState({ dirty: true });
}

export async function discardRecovery(id: string) {
  await window.gs.autosaveClear(id);
}
