import { DRAW_PRESETS } from './model/drawPresets';
import { recalcAll } from './stats/engine';
import { pythonScriptZip, scriptFileName } from './file/pythonScript';
import { setPrefs } from './model/prefs';
import { quickTransform, type QuickOp } from './model/quickTransform';
import { writeXlsx } from './file/xlsxWriter';
import { resultsSheets } from './file/resultsWorkbook';
import { showSheetNotes } from './components/SheetNotes';
import { readImportFile } from './file/importData';
import { runOnce } from './stats/engine';
import { closeDialog, deleteSheet, edit, emptyProject, loadProject, openDialog, openLearn, redo, selectDrawing, selectedIds, setActive, setSnap, setTool, showToast, undo, useStore, type DrawTool } from './model/store';
import type { AnalysisType, DataTable, Drawing, Graph, Id, Project } from './model/types';
import UTIF from 'utif';
import { copyGraphImage, exportGraph, graphSvg } from './graph/export';
import { drawingBox } from './graph/drawings';
import { resultLines } from './graph/liveResults';
import { applyScheme, formatFor, makeGraph } from './graph/defaults';
import { noteSchemeUsed } from './graph/schemes';
import { starSources } from './graph/stars';
import { ANALYSES, analysisDef, analysisName, appliesTo } from './model/analyses';
import { newId } from './model/ids';
import { exportLayout, printLayout } from './components/LayoutSheet';
import { buildReportHtml, reportBlocks } from './file/report';
import { buildDocx } from './file/docx';
import { makeContingencyTable, makeGroupedTable, makeMultivarTable, makeTable, makeXYTable, graphTable, canShareGraph, formatHasN, SAMPLE_GRAPH } from './model/table';
import { importPrismBytes, openWithDialog, save } from './file/io';
import { forgetResults } from './stats/engine';
import { cvdReport } from './components/dialogs/Stage21';
import { findSample, SAMPLE_PICK } from './model/gallery';

export function addTable(table: DataTable, graphType?: Graph['type']) {
  const graph = makeGraph(table);
  if (graphType) graph.type = graphType;
  // Survival analysis runs by itself, as soon as there is a survival table.
  const auto = ANALYSES.filter((a) => a.automatic && appliesTo(a, table));
  edit(`New table ${table.name}`, (p) => {
    p.tables[table.id] = table;
    p.graphs[graph.id] = graph;
    p.order.push(table.id);
    for (const def of auto) {
      const id = newId();
      p.analyses[id] = { id, name: analysisName(def.type, table, def.defaults), type: def.type, tableId: table.id, dataSetIds: table.dataSets.map((d) => d.id), params: { ...def.defaults } };
      p.order.push(id);
    }
    p.order.push(graph.id);
  });
  setActive(table.id);
}

export function uniqueName(base: string): string {
  const p = useStore.getState().project;
  const names = new Set([...Object.values(p.tables), ...Object.values(p.analyses), ...Object.values(p.graphs), ...Object.values(p.layouts ?? {}), ...Object.values(p.infos ?? {}), ...Object.values(p.scripts ?? {})].map((x) => x.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

export function addAnalysis(type: AnalysisType, tableId: Id, dataSetIds: Id[], params: Record<string, unknown>, activate = true): Id {
  const p = useStore.getState().project;
  const table = p.tables[tableId];
  const id = newId();
  const name = uniqueName(analysisName(type, table, params));
  const linkStars = type === 'ttest' || type === 'anova1' || type === 'anova2' || type === 'multit';
  edit(`New analysis`, (d) => {
    d.analyses[id] = { id, name, type, tableId, dataSetIds, params: { ...analysisDef(type).defaults, ...params } };
    d.order.push(id);
    // Graphs of this table without brackets get them from the new comparison.
    if (linkStars) {
      for (const g of Object.values(d.graphs)) {
        if (g.tableId === tableId && !g.stars?.analysisId) g.stars = { analysisId: id, show: 'significant', label: 'stars', fontSize: 14 };
      }
    }
  });
  if (activate) setActive(id);
  return id;
}

/** The same analysis with the same parameters on several tables, plus a results sheet that puts them side by side. */
export function addBatchAnalysis(type: AnalysisType, first: { tableId: Id; dataSetIds: Id[] }, others: Id[], params: Record<string, unknown>) {
  const p = useStore.getState().project;
  const def = analysisDef(type);
  const ids = [addAnalysis(type, first.tableId, first.dataSetIds, params, false)];
  const firstTable = p.tables[first.tableId];
  for (const tid of others) {
    const t = p.tables[tid];
    if (!t) continue;
    // The data sets in the same places as on the first table, else all that hold data.
    const withData = t.dataSets.filter((d) => d.sub.some((col) => col.some((v) => v !== null)) || (d.text ?? []).some((x) => x));
    const sameSpots = first.dataSetIds.map((id) => firstTable.dataSets.findIndex((d) => d.id === id)).map((i) => t.dataSets[i]).filter((d) => d && withData.includes(d));
    const sets = (sameSpots.length === first.dataSetIds.length ? sameSpots : withData).slice(0, def.maxSets).map((d) => d.id);
    ids.push(addAnalysis(type, tid, sets, params, false));
  }
  const sid = newId();
  const name = uniqueName(analysisName('batchSummary', firstTable, { label: def.label, ids }));
  edit('Summary of several tables', (d) => {
    d.analyses[sid] = { id: sid, name, type: 'batchSummary', tableId: first.tableId, dataSetIds: [], params: { ids, label: def.label } };
    d.order.push(sid);
  });
  setActive(sid);
}

export async function importData() {
  try {
    const picked = await window.gs.importPick();
    if (!picked) return;
    const ext = picked.name.toLowerCase().slice(picked.name.lastIndexOf('.'));
    if (ext === '.prism' || ext === '.pzfx') {
      importPrismBytes(picked.name, picked.bytes);
      return;
    }
    if (ext === '.sas7bdat') {
      showToast('Reading the SAS file…');
      let b = '';
      for (let i = 0; i < picked.bytes.length; i += 0x8000) b += String.fromCharCode(...picked.bytes.subarray(i, i + 0x8000));
      const r = await runOnce('readSas', {}, { b64: btoa(b) });
      const grid = (r.values?.grid ?? []) as string[][];
      openDialog({ kind: 'import', file: { name: picked.name, path: picked.path, sheets: [{ name: 'Data', grid }], fromStats: true } });
      return;
    }
    const file = readImportFile(picked.name, picked.bytes);
    if (picked.path) file.path = picked.path;
    openDialog({ kind: 'import', file });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

/** Import Folder (0.25): every CSV, text and Excel file in a folder, each as its own table. */
export async function importFolder() {
  try {
    const picked = await window.gs.importPickFolder();
    if (!picked) return;
    if (!picked.files.length) return showToast('There are no CSV, text or Excel files in that folder.', 'error');
    const files = [];
    const bad: string[] = [];
    for (const f of picked.files) {
      try {
        const file = readImportFile(f.name, f.bytes);
        file.path = f.path;
        files.push(file);
      } catch {
        bad.push(f.name);
      }
    }
    if (bad.length) showToast(`Could not read ${bad.join(', ')}.`, 'error');
    if (files.length) openDialog({ kind: 'importFolder', folder: picked.folder, files, more: picked.more });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

/** Every analysis's results in one Excel workbook: a contents sheet, then a sheet per analysis. */
export async function exportResultsXlsx(onlyIds?: string[]) {
  const { project: p, results } = useStore.getState();
  if (!Object.keys(p.analyses).length) return showToast('There are no analyses to export yet.', 'error');
  const { sheets, done, missing } = resultsSheets(p, results, onlyIds);
  if (!done) return showToast('No results are ready yet. Wait for the analyses to finish, then try again.', 'error');
  const where = await window.gs.exportSave({ defaultName: `${p.title || 'Untitled'} results.xlsx`, ext: 'xlsx', bytes: writeXlsx(sheets) });
  if (where) showToast(`Saved ${done} analys${done === 1 ? 'is' : 'es'} to one Excel file.${missing.length ? ` Not ready or failed: ${missing.join(', ')}.` : ''}`);
}

/** The whole project as a Word document: the same report, with the graphs as pictures (0.26). */
export async function exportReportWord() {
  const { project: p, results } = useStore.getState();
  if (!p.order.length) return showToast('The project is empty.', 'error');
  const { version } = await window.gs.info();
  // Graphs are drawn to PNG first, because the Word writer takes the bytes.
  const images: Record<string, { png: Uint8Array; width: number; height: number }> = {};
  for (const id of p.order) {
    const g = p.graphs[id];
    if (!g) continue;
    const t = graphTable(p.tables, g);
    if (!t) continue;
    try {
      const { width, height } = graphSvg(g, t);
      images[id] = { png: await exportGraph(g, t, { format: 'png', dpi: 200, transparent: false, color: 'rgb' }), width, height };
    } catch {
      /* a graph that cannot be drawn is noted in the report */
    }
  }
  const blocks = reportBlocks(p, results, { version, graphImage: (id) => images[id] ?? null });
  const bytes = buildDocx(blocks, { title: p.title || 'Untitled', subtitle: `Report made by GraphStat ${version} on ${new Date().toLocaleString()}` });
  const where = await window.gs.exportSave({ defaultName: `${p.title || 'Untitled'} report.docx`, ext: 'docx', bytes });
  if (where) showToast('Saved the report as a Word document.');
}

/** The whole project as a report: data, results with notes, methods and checks, and graphs (0.19). */
export async function exportReport(kind: 'html' | 'pdf') {
  const { project: p, results } = useStore.getState();
  if (!p.order.length) return showToast('The project is empty.', 'error');
  const { version } = await window.gs.info();
  const html = buildReportHtml(p, results, {
    version,
    graphSvg: (id) => {
      const t = graphTable(p.tables, p.graphs[id]);
      return t ? graphSvg(p.graphs[id], t).svg : null;
    },
  });
  const bytes = kind === 'html' ? new TextEncoder().encode(html) : await window.gs.reportPdf({ html, pageSize: navigator.language === 'en-US' ? 'Letter' : 'A4' });
  const where = await window.gs.exportSave({ defaultName: `${p.title || 'Untitled'} report.${kind}`, ext: kind, bytes });
  if (where) showToast(`Saved the report as ${kind === 'html' ? 'a web page' : 'a PDF'}.`);
}

/** A new table with every value of this one transformed: logs, ranks, z scores, normalized (0.17). */
export function quickTransformTable(tableId: Id | null, op: QuickOp) {
  const t = tableId ? useStore.getState().project.tables[tableId] : undefined;
  if (!t) return showToast('Select a data table first.');
  if (!['column', 'xy', 'grouped', 'multivar', 'nested'].includes(t.kind) || t.yFormat !== 'raw')
    return showToast('Quick transforms work on tables of raw values (column, XY, grouped, nested and multiple variables tables).', 'error');
  const { table, skipped } = quickTransform(t, op);
  table.name = uniqueName(table.name);
  addTable(table);
  setActive(table.id);
  if (skipped) showToast(`${skipped} value${skipped === 1 ? '' : 's'} could not be transformed (such as the log of 0 or a negative number) and ${skipped === 1 ? 'was' : 'were'} left blank.`, 'error');
}

export function addGraphOf(tableId: Id) {
  const p = useStore.getState().project;
  const table = p.tables[tableId];
  if (!table) return;
  const g = makeGraph(table);
  g.name = uniqueName(table.name);
  edit('New graph', (d) => {
    d.graphs[g.id] = g;
    d.order.push(g.id);
  });
  setActive(g.id);
}

/** Copy a data table (with a new graph), a results sheet or a graph. */
export function duplicateSheet(id: Id) {
  const p = useStore.getState().project;
  if (p.tables[id]) {
    const t = structuredClone(p.tables[id]);
    const idMap = new Map<string, string>();
    t.id = newId();
    t.name = uniqueName(`${t.name} copy`);
    t.dataSets.forEach((d) => {
      const nid = newId();
      idMap.set(d.id, nid);
      d.id = nid;
    });
    return addTable(t);
  }
  if (p.analyses[id]) {
    const a = structuredClone(p.analyses[id]);
    a.id = newId();
    a.name = uniqueName(`${a.name} copy`);
    edit('Duplicate results', (d) => {
      d.analyses[a.id] = a;
      d.order.push(a.id);
    });
    return setActive(a.id);
  }
  if (p.graphs[id]) {
    const g = structuredClone(p.graphs[id]);
    g.id = newId();
    g.name = uniqueName(`${g.name} copy`);
    edit('Duplicate graph', (d) => {
      d.graphs[g.id] = g;
      d.order.push(g.id);
    });
    return setActive(g.id);
  }
}

/** The data table a sheet belongs to: the table itself, the table an analysis or graph uses. */
function familyTable(p: ReturnType<typeof useStore.getState>['project'], id: Id): Id | undefined {
  return p.tables[id] ? id : p.analyses[id]?.tableId ?? p.graphs[id]?.tableId;
}

/**
 * Duplicate family: copy a data table with every analysis and graph made from it, all linked to the copy.
 * With `empty` the copy keeps its layout (titles, X values, row titles) but no Y values, ready for new data.
 * With `graphOnly` only that graph comes along (Clone graph: a new empty table that a graph's look is copied to).
 */
export function duplicateFamily(id: Id, empty: boolean, graphOnly?: Id) {
  const p = useStore.getState().project;
  const tid = familyTable(p, id);
  if (!tid) return showToast('Select a data table, results sheet or graph first.');
  const table = p.tables[tid];
  const analyses = graphOnly ? [] : Object.values(p.analyses).filter((a) => a.tableId === tid);
  const graphs = graphOnly ? [p.graphs[graphOnly]].filter(Boolean) : Object.values(p.graphs).filter((g) => g.tableId === tid);
  // Give every copied object a new id, and point every reference to an old id at its copy.
  const ids = new Map<string, string>();
  ids.set(table.id, newId());
  table.dataSets.forEach((d) => ids.set(d.id, newId()));
  analyses.forEach((a) => ids.set(a.id, newId()));
  graphs.forEach((g) => ids.set(g.id, newId()));
  const remap = <T,>(obj: T): T => {
    let json = JSON.stringify(obj);
    for (const [a, b] of ids) json = json.split(`"${a}"`).join(`"${b}"`);
    return JSON.parse(json) as T;
  };
  const t = remap(table);
  t.name = uniqueName(empty ? `${table.name} (new data)` : `${table.name} copy`);
  if (empty) {
    t.dataSets = t.dataSets.map((d) => ({ ...d, sub: d.sub.map((c) => c.map(() => null)), text: d.text ? d.text.map(() => null) : d.text }));
  }
  const taken = new Set<string>([t.name]);
  const name = (base: string) => {
    let n = uniqueName(base);
    for (let i = 2; taken.has(n); i++) n = `${base} ${i}`;
    taken.add(n);
    return n;
  };
  const an = analyses.map((a) => ({ ...remap(a), name: name(a.name.includes(table.name) ? a.name.split(table.name).join(t.name) : `${a.name} copy`) }));
  const gr = graphs.map((g) => {
    const c = remap(g);
    // A graph named after its table takes the new table's name, as new graphs do.
    c.name = g.name === table.name ? t.name : name(`${g.name} copy`);
    // Brackets that came from an analysis that was not copied are dropped.
    if (c.stars?.analysisId && !an.some((a) => a.id === c.stars!.analysisId)) c.stars = { ...c.stars, analysisId: null };
    return c;
  });
  edit(graphOnly ? 'Clone graph' : 'Duplicate family', (d) => {
    d.tables[t.id] = t;
    d.order.push(t.id);
    for (const a of an) {
      d.analyses[a.id] = a;
      d.order.push(a.id);
    }
    for (const g of gr) {
      d.graphs[g.id] = g;
      d.order.push(g.id);
    }
  });
  setActive(graphOnly ? gr[0]?.id ?? t.id : t.id);
  showToast(graphOnly ? 'Cloned the graph with a new, empty data table. Enter the new data in the table.' : `Copied the table with ${an.length} analys${an.length === 1 ? 'is' : 'es'} and ${gr.length} graph${gr.length === 1 ? '' : 's'}.`);
}

/** Add every data set of another table to a graph (a table dragged from the navigator onto the graph). */
export function addTableToGraph(graphId: Id, tableId: Id) {
  const p = useStore.getState().project;
  const g = p.graphs[graphId];
  const base = g && p.tables[g.tableId];
  const other = p.tables[tableId];
  if (!g || !base || !other) return;
  if (tableId === g.tableId || g.extraTables?.includes(tableId)) return showToast(`${other.name} is already on this graph.`);
  if (!canShareGraph(base, other)) return showToast(`Only ${base.kind === 'xy' ? 'XY' : base.kind === 'survival' ? 'survival' : 'column'} tables can be added to this graph${base.kind === 'column' || base.kind === 'xy' || base.kind === 'survival' ? '' : ' type'}.`, 'error');
  edit(`Add ${other.name} to graph`, (d) => {
    const gg = d.graphs[graphId];
    gg.extraTables = [...(gg.extraTables ?? []), tableId];
    const start = gg.dataSetIds.length;
    other.dataSets.forEach((ds, i) => {
      if (!gg.dataSetIds.includes(ds.id)) gg.dataSetIds.push(ds.id);
      if (!gg.formats[ds.id]) gg.formats[ds.id] = formatFor(start + i, gg.colorScheme);
    });
  });
  showToast(`Added the data sets of ${other.name} to the graph. Remove them in Format Graph, Data on this graph.`);
}

/** Ask to save unsaved work. Returns false if the person cancelled. */
export async function guardUnsaved(): Promise<boolean> {
  const s = useStore.getState();
  if (!s.dirty || !s.project.order.length) return true;
  const answer = await window.gs.confirmClose({ dirty: true, title: s.project.title });
  if (answer === 'cancel') return false;
  if (answer === 'save') return save(false);
  return true;
}

export async function newProject() {
  if (!(await guardUnsaved())) return;
  forgetResults();
  loadProject(emptyProject(), null);
  openDialog({ kind: 'newTable' });
}

function inTextField(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export function runCommand(cmd: string) {
  const s = useStore.getState();
  const active = s.active;
  const p = s.project;
  const graphId = active && p.graphs[active] ? active : null;
  const tableId = active && p.tables[active] ? active : active && p.analyses[active] ? p.analyses[active].tableId : graphId ? p.graphs[graphId].tableId : null;
  if (cmd === 'data.dates') return openDialog({ kind: 'dates', tableId });
  if (cmd === 'sheet.manage') return openDialog({ kind: 'sheets' });
  if (cmd === 'view.check') return openDialog({ kind: 'projectCheck' });
  if (cmd === 'file.startTemplate') return openDialog({ kind: 'startTemplate' });
  if (cmd === 'data.workflow') return openDialog({ kind: 'workflow', tableId: tableId ?? undefined });
  if (cmd === 'data.tint') return openDialog({ kind: 'cellTint', tableId: tableId ?? undefined });
  if (cmd === 'data.summarise') {
    if (!Object.keys(p.tables).length) return showToast('Make a data table first.');
    return openDialog({ kind: 'summarise', tableId: tableId ?? undefined });
  }

  if (cmd === 'file.bigFile') return openDialog({ kind: 'bigFile' });
  if (cmd === 'file.writeup') return openDialog({ kind: 'writeup' });
  if (cmd === 'file.reanalyse') return openDialog({ kind: 'reanalyse' });
  if (cmd === 'graph.smallMultiples') return openDialog({ kind: 'smallMultiples' });
  if (cmd === 'file.journalTable') return openDialog({ kind: 'journalTable' });
  if (cmd === 'file.numbering') return openDialog({ kind: 'numbering' });
  if (cmd === 'file.compare') return openDialog({ kind: 'compare' });
  if (cmd === 'graph.annotations') return openDialog({ kind: 'annotations', graphId: graphId ?? undefined });
  if (cmd === 'graph.caption') {
    // The caption is written for the graph or figure page that is open.
    const id = useStore.getState().active;
    const p = useStore.getState().project;
    if (!id || (!p.graphs[id] && !p.layouts?.[id])) return showToast('Open a graph or a figure page first.');
    return openDialog({ kind: 'caption', sheetId: id });
  }
  if (cmd.startsWith('data.tool:')) return openDialog({ kind: 'dataTools', tool: cmd.slice('data.tool:'.length) as 'formula' | 'bin' | 'reshape' | 'merge', tableId });
  if (cmd.startsWith('table.quick:')) return quickTransformTable(tableId, cmd.slice('table.quick:'.length) as QuickOp);
  if (cmd === 'view.history') return openDialog({ kind: 'history' });
  if (cmd === 'view.search') return openDialog({ kind: 'search' });
  if (cmd === 'view.palette') return openDialog({ kind: 'palette' });
  if (cmd === 'analyze.whichTest') return openDialog({ kind: 'whichTest' });
  if (cmd === 'data.plate') return openDialog({ kind: 'plate' });
  if (cmd === 'analyze.elisa') return openDialog({ kind: 'elisa' });
  if (cmd.startsWith('analyze.assay:')) return openDialog({ kind: 'assay', type: cmd.slice(14) as AnalysisType });
  if (cmd === 'help.samples') return openDialog({ kind: 'gallery' });
  if (cmd === 'data.pasteSpecial') return openDialog({ kind: 'pasteSpecial' });
  if (cmd === 'data.clean') return openDialog({ kind: 'cleaning', tableId });
  if (cmd === 'file.versions') return openDialog({ kind: 'versions' });
  if (cmd === 'view.audit') return openDialog({ kind: 'audit' });
  if (cmd === 'help.pages') return openDialog({ kind: 'help' });
  if (cmd === 'help.tour') return openLearn();
  if (cmd === 'help.learn') return openLearn();
  if (cmd === 'file.exportPython') return void exportPythonScript(active);
  if (cmd.startsWith('view.cvd:')) {
    const mode = cmd.slice('view.cvd:'.length) as 'none' | 'deutan' | 'protan' | 'tritan' | 'gray';
    useStore.setState({ cvd: mode });
    if (mode !== 'none') setTimeout(() => showToast(cvdReport(mode)), 50);
    return;
  }
  if (cmd === 'analyze.recalcAll') {
    if (useStore.getState().engine.status !== 'ready') return showToast('The statistics engine is still starting. Try again in a moment.');
    const n = Object.keys(p.analyses).length;
    if (!n) return showToast('There are no analyses to recalculate.');
    recalcAll();
    return showToast(`Recalculating ${n} analys${n === 1 ? 'is' : 'es'}.`);
  }
  if (cmd === 'table.checks') return openDialog({ kind: 'dataChecks', tableId });
  if (cmd === 'view.shortcuts') return openDialog({ kind: 'shortcuts' });
  if (cmd === 'view.darkTheme') {
    const dark = document.documentElement.dataset.theme === 'dark';
    return setPrefs({ theme: dark ? 'light' : 'dark' });
  }
  if (cmd === 'view.colStats') {
    if (!tableId) return showToast('Select a data table first.');
    return edit('Column statistics', (d) => {
      d.tables[tableId].showStats = !d.tables[tableId].showStats;
    });
  }
  switch (cmd) {
    case 'file.new':
      return newProject();
    case 'file.open':
      return openWithDialog(guardUnsaved);
    case 'file.import':
      return importData();
    case 'file.importFolder':
      return importFolder();
    case 'view.summary':
      return openDialog({ kind: 'summary' });
    case 'file.exportReportWord':
      return exportReportWord();
    case 'file.exportReportHtml':
      return exportReport('html');
    case 'file.exportReportPdf':
      return exportReport('pdf');
    case 'file.exportResultsXlsx':
      return exportResultsXlsx();
    case 'file.save':
      return save(false);
    case 'file.saveAs':
      return save(true);
    case 'file.export':
      if (graphId) return openDialog({ kind: 'export', graphId });
      return showToast('Select a graph to export.');
    case 'edit.undo':
      if (inTextField()) return document.execCommand('undo');
      return undo();
    case 'edit.redo':
      if (inTextField()) return document.execCommand('redo');
      return redo();
    case 'insert.table':
      return openDialog({ kind: 'newTable' });
    case 'insert.graph':
      return openDialog({ kind: 'newGraph' });
    case 'analyze.new':
      if (!Object.keys(p.tables).length) return showToast('Make a data table first.');
      return openDialog({ kind: 'analyze', tableId: tableId ?? undefined });
    case 'data.rowFilter':
      if (active && p.analyses[active]) return openDialog({ kind: 'rowFilter', analysisId: active });
      if (graphId) return openDialog({ kind: 'rowFilter', graphId });
      return showToast('Open a results sheet or a graph first: the filter belongs to it, not to the table.');
    case 'file.rscript':
      if (!Object.keys(p.analyses).length) return showToast('Run an analysis first: the script is written from one.');
      return openDialog({ kind: 'rscript', analysisId: active && p.analyses[active] ? active : undefined });
    case 'analyze.params':
      if (active && p.analyses[active]) return openDialog({ kind: 'params', analysisId: active });
      return showToast('Select a results sheet to change its parameters.');
    case 'change.look':
      if (graphId) return openDialog({ kind: 'graphStyle2', graphId });
      return showToast('Select a graph first.');
    case 'change.graphType':
      if (graphId) return openDialog({ kind: 'graphType', graphId });
      return showToast('Select a graph first.');
    case 'change.formatGraph':
      if (graphId) return openDialog({ kind: 'formatGraph', graphId });
      return showToast('Select a graph first.');
    case 'change.formatAxes':
      if (graphId) return openDialog({ kind: 'formatAxes', graphId });
      return showToast('Select a graph first.');
    case 'change.defineScheme':
      if (graphId) return openDialog({ kind: 'defineScheme', graphId });
      return showToast('Select a graph first.');
    case 'change.colorScheme':
      if (graphId) return openDialog({ kind: 'colorScheme', graphId });
      return showToast('Select a graph first.');
    case 'change.stars':
    case 'change.pairwise':
      if (graphId) return openDialog({ kind: 'pairwise', graphId });
      return showToast('Select a graph first.');
    case 'change.pairwiseChoose':
      if (graphId) return openDialog({ kind: 'pairwise', graphId, tab: 'comparisons' });
      return showToast('Select a graph first.');
    case 'change.pairwiseAuto': {
      if (!graphId) return showToast('Select a graph first.');
      const src = starSources(p, p.graphs[graphId]);
      if (!src.length) return showToast('Analyze this table with a t test or one-way ANOVA first. Its comparisons can then be drawn on the graph.');
      return edit('Add pairwise comparisons', (d) => {
        const g = d.graphs[graphId];
        g.stars = { ...(g.stars ?? { show: 'significant', label: 'stars', fontSize: 14 }), analysisId: src[src.length - 1].id, hidden: [] };
      });
    }
    case 'change.pairwiseRemove':
      if (!graphId) return showToast('Select a graph first.');
      return edit('Remove pairwise comparisons', (d) => {
        const g = d.graphs[graphId];
        if (g.stars) g.stars.analysisId = null;
      });
    case 'change.frame':
    case 'change.xAxis':
    case 'change.yAxis':
    case 'change.y2Axis':
    case 'change.titles':
      if (graphId && cmd === 'change.y2Axis' && p.tables[p.graphs[graphId].tableId]?.kind !== 'xy') return showToast('A right Y axis is available on XY graphs.');
      if (graphId) return openDialog({ kind: 'formatAxes', graphId, tab: ({ 'change.frame': 'frame', 'change.xAxis': 'x', 'change.yAxis': 'y', 'change.y2Axis': 'y2', 'change.titles': 'titles' } as const)[cmd] });
      return showToast('Select a graph first.');
    case 'change.dataSetOrder':
      if (graphId) return openDialog({ kind: 'formatGraph', graphId, tab: 'sets' });
      return showToast('Select a graph first.');
    case 'change.reverseOrder':
      if (!graphId) return showToast('Select a graph first.');
      return edit('Reverse data set order', (d) => {
        d.graphs[graphId].dataSetIds.reverse();
      });
    case 'change.smaller':
    case 'change.larger': {
      if (!graphId) return showToast('Select a graph first.');
      const k = cmd === 'change.larger' ? 1.15 : 1 / 1.15;
      return edit(cmd === 'change.larger' ? 'Larger graph' : 'Smaller graph', (d) => {
        const g = d.graphs[graphId];
        g.plotHeight = Math.round(Math.max(60, g.plotHeight * k));
        g.columnWidth = Math.round(Math.max(10, g.columnWidth * k));
        if (g.plotWidth) g.plotWidth = Math.round(Math.max(60, g.plotWidth * k));
      });
    }
    case 'insert.layout': {
      const lid = newId();
      const graphsNow = p.order.filter((g) => p.graphs[g]);
      edit('New layout', (d) => {
        d.layouts ??= {};
        d.layouts[lid] = { id: lid, name: uniqueName('Layout 1'), orientation: 'portrait', items: [], autoLetters: true };
        d.order.push(lid);
      });
      setActive(lid);
      if (!graphsNow.length) showToast('Make a graph first, then drag it onto the layout.');
      return;
    }
    case 'insert.info': {
      const iid = newId();
      edit('New info sheet', (d) => {
        d.infos ??= {};
        d.infos[iid] = { id: iid, name: uniqueName('Project info'), notes: '', constants: [{ name: 'Experiment date', value: new Date().toISOString().slice(0, 10) }, { name: 'Experimenter', value: '' }] };
        d.order.push(iid);
      });
      setActive(iid);
      return;
    }
    case 'insert.script': {
      const sid = newId();
      edit('New script sheet', (d) => {
        d.scripts ??= {};
        // Start on the table the user is looking at, or the one behind the open results or graph.
        const near = active ? d.tables[active]?.id ?? d.analyses[active]?.tableId ?? d.graphs[active]?.tableId : undefined;
        d.scripts[sid] = { id: sid, name: uniqueName('Script'), code: '', tableId: near ?? Object.values(d.tables)[0]?.id };
        d.order.push(sid);
      });
      setActive(sid);
      return;
    }
    case 'layout.export':
      if (active && p.layouts?.[active]) return void exportLayout(active, 'pdf');
      return showToast('Open a layout first.');
    case 'edit.prefs':
      return openDialog({ kind: 'prefs' });
    case 'file.saveTemplate':
      if (!p.order.length) return showToast('The project is empty. Add a data table first.');
      return openDialog({ kind: 'saveTemplate' });
    case 'file.fromTemplate':
      return void guardUnsaved().then((ok) => ok && openDialog({ kind: 'fromTemplate' }));
    case 'analyze.power':
      return openDialog({ kind: 'power' });
    case 'view.notes':
      if (!active) return showToast('Open a sheet first.');
      return showSheetNotes();
    case 'method.save':
    case 'method.apply':
    case 'edit.find': {
      const tid = active && p.tables[active] ? active : active && p.analyses[active] ? p.analyses[active].tableId : active && p.graphs[active] ? p.graphs[active].tableId : null;
      if (cmd === 'edit.find') return openDialog({ kind: 'findReplace', tableId: tid });
      if (!tid) return showToast('Select a data table first.');
      return openDialog({ kind: cmd === 'method.save' ? 'saveMethod' : 'applyMethod', tableId: tid });
    }
    case 'table.format': {
      const tid = active && p.tables[active] ? active : active && p.analyses[active] ? p.analyses[active].tableId : active && p.graphs[active] ? p.graphs[active].tableId : null;
      if (tid) return openDialog({ kind: 'formatTable', tableId: tid });
      return showToast('Select a data table first.');
    }
    case 'insert.duplicate':
      if (active) return duplicateSheet(active);
      return showToast('Select a sheet to duplicate.');
    case 'insert.family':
    case 'insert.familyEmpty':
      if (active) return duplicateFamily(active, cmd === 'insert.familyEmpty');
      return showToast('Select a data table, results sheet or graph first.');
    case 'insert.cloneGraph':
      if (active && useStore.getState().project.graphs[active]) return duplicateFamily(active, true, active);
      return showToast('Open the graph to clone first.');
    case 'sheet.delete':
      if (active) deleteSheet(active);
      return;
    case 'change.templates':
      if (!graphId) return showToast('Select a graph first.');
      return openDialog({ kind: 'graphTemplates', graphId });
    case 'change.styles':
      if (!graphId) return showToast('Select a graph first.');
      return openDialog({ kind: 'graphStyles', graphId });
    case 'change.magic':
      if (!graphId) return showToast('Select a graph first.');
      return openDialog({ kind: 'magic', graphId });
    case 'draw.delete':
    case 'draw.format':
    case 'text.bold':
    case 'text.italic':
    case 'text.underline':
    case 'text.larger':
    case 'text.smaller':
    case 'text.left':
    case 'text.center':
    case 'text.right':
    case 'text.super':
    case 'text.sub':
    case 'text.rotL':
    case 'text.rotR':
    case 'arrange.front':
    case 'arrange.back':
    case 'arrange.forward':
    case 'arrange.backward':
    case 'arrange.duplicate':
    case 'arrange.lock':
    case 'arrange.group':
    case 'arrange.ungroup':
    case 'arrange.snap':
    case 'arrange.distribute:h':
    case 'arrange.distribute:v':
      return drawingCommand(cmd);
    default:
      if (cmd.startsWith('text.color:') || cmd.startsWith('text.font:') || cmd.startsWith('text.size:') || cmd.startsWith('text.spacing:') || cmd.startsWith('arrange.align:')) return drawingCommand(cmd);
      if (cmd.startsWith('draw.') && (cmd === 'draw.select' || cmd === 'draw.lasso' || DRAW_PRESETS[cmd.slice(5)])) {
        if (!graphId) return showToast('Select a graph first.');
        return setTool(cmd.slice(5) as DrawTool);
      }
      if (cmd.startsWith('change.scheme:')) {
        if (!graphId) return showToast('Select a graph first.');
        const id = cmd.slice('change.scheme:'.length);
        noteSchemeUsed(id);
        return edit('Color scheme', (d) => applyScheme(d.graphs[graphId], id));
      }
      if (moreCommands(cmd, graphId, tableId)) return;
      // Commands handled by the sheet that is showing (for example the data grid).
      window.dispatchEvent(new CustomEvent('gs-command', { detail: cmd }));
  }
}

export { closeDialog };

/** Commands that act on the selected text box, line or shape. */
function drawingCommand(cmd: string) {
  const s = useStore.getState();
  if (cmd === 'arrange.snap') return setSnap(!s.snap);
  const sel = s.drawSel;
  const g = sel ? s.project.graphs[sel.graphId] : undefined;
  const d = g?.drawings?.find((x) => x.id === sel!.id);
  if (!sel || !d || !g) return showToast('Select a text box, line or shape on the graph first.');
  const ids = selectedIds(sel);
  const many = ids.length > 1;
  // Commands on one object's look change every selected object.
  const change = (label: string, fn: (x: Drawing) => void) =>
    edit(label, (p) => {
      for (const t of p.graphs[sel.graphId].drawings ?? []) if (ids.includes(t.id)) fn(t);
    });
  const nudge = (x: Drawing, dx: number, dy: number) => {
    x.x += dx;
    x.y += dy;
    if (x.x2 !== undefined) x.x2 += dx;
    if (x.y2 !== undefined) x.y2 += dy;
  };
  switch (cmd) {
    case 'draw.delete':
      selectDrawing(null);
      return edit(many ? 'Delete objects' : 'Delete object', (p) => {
        const gg = p.graphs[sel.graphId];
        gg.drawings = (gg.drawings ?? []).filter((x) => !ids.includes(x.id));
      });
    case 'arrange.group': {
      if (!many) return showToast('Shift-click two or more objects to group them.');
      const gid = newId();
      return change('Group objects', (x) => void (x.group = gid));
    }
    case 'arrange.ungroup':
      return change('Ungroup objects', (x) => void delete x.group);
    case 'arrange.distribute:h':
    case 'arrange.distribute:v': {
      if (ids.length < 3) return showToast('Select three or more objects to distribute them.');
      const horiz = cmd.endsWith(':h');
      const items = (g.drawings ?? []).filter((x) => ids.includes(x.id)).map((x) => ({ id: x.id, b: drawingBox(x) }));
      items.sort((a, b) => (horiz ? a.b.x + a.b.w / 2 - (b.b.x + b.b.w / 2) : a.b.y + a.b.h / 2 - (b.b.y + b.b.h / 2)));
      // Equal gaps between neighbours, the first and last staying where they are.
      const size = items.reduce((t, it) => t + (horiz ? it.b.w : it.b.h), 0);
      const first = items[0].b;
      const last = items[items.length - 1].b;
      const span = horiz ? last.x + last.w - first.x : last.y + last.h - first.y;
      const gap = (span - size) / (items.length - 1);
      const shiftBy: Record<string, number> = {};
      let at = horiz ? first.x : first.y;
      for (const it of items) {
        shiftBy[it.id] = at - (horiz ? it.b.x : it.b.y);
        at += (horiz ? it.b.w : it.b.h) + gap;
      }
      return change('Distribute objects', (x) => (x.locked ? undefined : horiz ? nudge(x, shiftBy[x.id], 0) : nudge(x, 0, shiftBy[x.id])));
    }
    case 'draw.format':
      return openDialog({ kind: 'drawing', graphId: sel.graphId, drawingId: sel.id });
    case 'text.bold':
      return change('Bold', (x) => void (x.bold = !x.bold));
    case 'text.italic':
      return change('Italic', (x) => void (x.italic = !x.italic));
    case 'text.underline':
      return change('Underline', (x) => void (x.underline = !x.underline));
    case 'text.larger':
      return change('Larger text', (x) => void (x.fontSize = Math.min(96, Math.round((x.fontSize ?? 14) + 2))));
    case 'text.smaller':
      return change('Smaller text', (x) => void (x.fontSize = Math.max(6, Math.round((x.fontSize ?? 14) - 2))));
    case 'text.super':
      return change('Superscript', (x) => void (x.script = x.script === 'super' ? undefined : 'super'));
    case 'text.sub':
      return change('Subscript', (x) => void (x.script = x.script === 'sub' ? undefined : 'sub'));
    case 'text.rotL':
      return change('Rotate', (x) => void (x.rotate = ((((x.rotate ?? 0) - 90 + 180) % 360) + 360) % 360 - 180));
    case 'text.rotR':
      return change('Rotate', (x) => void (x.rotate = ((((x.rotate ?? 0) + 90 + 180) % 360) + 360) % 360 - 180));
    case 'arrange.front':
    case 'arrange.back':
      return edit(cmd === 'arrange.front' ? 'Bring to front' : 'Send to back', (p) => {
        const gg = p.graphs[sel.graphId];
        const list = gg.drawings ?? [];
        const picked = list.filter((x) => ids.includes(x.id));
        const rest = list.filter((x) => !ids.includes(x.id));
        gg.drawings = cmd === 'arrange.front' ? [...rest, ...picked] : [...picked, ...rest];
      });
    case 'arrange.forward':
    case 'arrange.backward':
      return edit(cmd === 'arrange.forward' ? 'Bring forward' : 'Send backward', (p) => {
        const list = p.graphs[sel.graphId].drawings ?? [];
        const i = list.findIndex((x) => x.id === sel.id);
        const j = cmd === 'arrange.forward' ? i + 1 : i - 1;
        if (i >= 0 && j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
      });
    case 'arrange.duplicate': {
      const groups: Record<string, string> = {};
      const copies = (g.drawings ?? [])
        .filter((x) => ids.includes(x.id))
        .map((x) => {
          const copy = { ...JSON.parse(JSON.stringify(x)), id: newId() } as Drawing;
          nudge(copy, 12, 12);
          copy.locked = false;
          if (copy.group) copy.group = groups[copy.group] ??= newId();
          return copy;
        });
      edit(many ? 'Duplicate objects' : 'Duplicate object', (p) => {
        const gg = p.graphs[sel.graphId];
        gg.drawings = [...(gg.drawings ?? []), ...copies];
      });
      return selectDrawing({ graphId: sel.graphId, id: copies[copies.length - 1].id, ids: copies.map((c) => c.id) });
    }
    case 'arrange.lock':
      return change(d.locked ? 'Unlock object' : 'Lock object', (x) => void (x.locked = !x.locked));
    case 'text.left':
    case 'text.center':
    case 'text.right': {
      const align = cmd === 'text.left' ? 'start' : cmd === 'text.center' ? 'middle' : 'end';
      return change('Align text', (x) => void (x.align = align));
    }
    default:
      if (cmd.startsWith('text.color:')) return change('Color', (x) => void (x.color = cmd.slice('text.color:'.length)));
      if (cmd.startsWith('text.font:')) return change('Font', (x) => void (x.font = cmd.slice('text.font:'.length)));
      if (cmd.startsWith('text.size:')) return change('Font size', (x) => void (x.fontSize = Number(cmd.slice('text.size:'.length))));
      if (cmd.startsWith('text.spacing:')) return change('Line spacing', (x) => void (x.lineHeight = Number(cmd.slice('text.spacing:'.length))));
      if (cmd.startsWith('arrange.align:') && many) {
        // Several objects: line them up with each other, on the edges or centers of the box around them all.
        const how = cmd.slice('arrange.align:'.length);
        const boxes = (g.drawings ?? []).filter((x) => ids.includes(x.id)).map((x) => drawingBox(x));
        const L = Math.min(...boxes.map((b) => b.x));
        const T = Math.min(...boxes.map((b) => b.y));
        const R = Math.max(...boxes.map((b) => b.x + b.w));
        const B = Math.max(...boxes.map((b) => b.y + b.h));
        return change('Align objects', (x) => {
          if (x.locked) return;
          const b = drawingBox(x);
          const dx = how === 'left' ? L - b.x : how === 'center' ? (L + R) / 2 - (b.x + b.w / 2) : how === 'right' ? R - (b.x + b.w) : 0;
          const dy = how === 'top' ? T - b.y : how === 'middle' ? (T + B) / 2 - (b.y + b.h / 2) : how === 'bottom' ? B - (b.y + b.h) : 0;
          nudge(x, Math.round(dx), Math.round(dy));
        });
      }
      if (cmd.startsWith('arrange.align:')) {
        const how = cmd.slice('arrange.align:'.length);
        const gr = s.project.graphs[sel.graphId];
        // Align to the page of the graph: its plot width and height plus the margins the editor shows.
        const page = document.querySelector('.graph-page svg:not(.draw-layer)') as SVGSVGElement | null;
        const W = page ? page.width.baseVal.value : (gr.plotWidth ?? 360) + 120;
        const H = page ? page.height.baseVal.value : (gr.plotHeight ?? 260) + 120;
        const b = drawingBox(d);
        const dx = how === 'left' ? 4 - b.x : how === 'center' ? W / 2 - (b.x + b.w / 2) : how === 'right' ? W - 4 - (b.x + b.w) : 0;
        const dy = how === 'top' ? 4 - b.y : how === 'middle' ? H / 2 - (b.y + b.h / 2) : how === 'bottom' ? H - 4 - (b.y + b.h) : 0;
        return change('Align object', (x) => {
          x.x += dx;
          x.y += dy;
          if (x.x2 !== undefined) x.x2 += dx;
          if (x.y2 !== undefined) x.y2 += dy;
        });
      }
  }
}

/** Add a text box to a graph and select it. */
function addText(graphId: Id, text: string, extra: Partial<Drawing> = {}) {
  const d: Drawing = { id: newId(), kind: 'text', x: 24, y: 28, text, fontSize: 12, color: '#222222', ...extra };
  edit('Add text', (p) => {
    const g = p.graphs[graphId];
    g.drawings = [...(g.drawings ?? []), d];
  });
  selectDrawing({ graphId, id: d.id });
}

/** Turn a picture file into a data URL, decoding TIFF ourselves since the browser cannot show it. */
async function pictureUrl(name: string, bytes: Uint8Array): Promise<{ url: string; w: number; h: number }> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  let url: string;
  if (ext === 'tif' || ext === 'tiff') {
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const ifds = UTIF.decode(buf);
    UTIF.decodeImage(buf, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]);
    const c = document.createElement('canvas');
    c.width = ifds[0].width;
    c.height = ifds[0].height;
    c.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(rgba), c.width, c.height), 0, 0);
    url = c.toDataURL('image/png');
  } else {
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }[ext] ?? 'application/octet-stream';
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    url = `data:${mime};base64,${btoa(bin)}`;
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  return { url, w: img.naturalWidth || 200, h: img.naturalHeight || 150 };
}

const INFO: Record<string, (p: Project, graphId: Id) => string> = {
  date: () => new Date().toLocaleDateString(),
  time: () => new Date().toLocaleTimeString(),
  datetime: () => new Date().toLocaleString(),
  project: (p) => p.title || 'Untitled',
  file: () => {
    const f = useStore.getState().filePath;
    return f ? f.split(/[\\/]/).pop()! : 'Not saved yet';
  },
  graph: (p, g) => p.graphs[g]?.name ?? '',
  table: (p, g) => p.tables[p.graphs[g]?.tableId]?.name ?? '',
};

/** Toolbar and menu commands added in 0.9: sheets, clipboard, family, pictures, info, help. Returns true when handled. */
function moreCommands(cmd: string, graphId: Id | null, tableId: Id | null): boolean {
  const s = useStore.getState();
  const p = s.project;
  const needGraph = () => {
    if (!graphId) showToast('Select a graph first.');
    return graphId;
  };
  if (cmd.startsWith('change.pairwiseAuto:')) {
    const g = needGraph();
    if (!g) return true;
    pairwiseFor(g, cmd.slice('change.pairwiseAuto:'.length) as 'all' | 'control' | 'adjacent');
    return true;
  }
  if (cmd.startsWith('change.legend:')) {
    const g = needGraph();
    if (!g) return true;
    const place = cmd.slice('change.legend:'.length);
    edit(place === 'none' ? 'Hide legend' : 'Place legend', (d) => {
      const gr = d.graphs[g];
      gr.showLegend = place !== 'none';
      if (place === 'right' || place === 'bottom') {
        gr.legendPlace = place;
        gr.legendPos = undefined; // back to its usual place
      }
    });
    return true;
  }
  if (cmd.startsWith('analyze.pick:')) {
    openDialog({ kind: 'analyze', tableId: tableId ?? undefined, pick: cmd.slice('analyze.pick:'.length) });
    return true;
  }
  if (cmd === 'sheet.rename') {
    if (s.active) window.dispatchEvent(new CustomEvent('gs-rename', { detail: s.active }));
    return true;
  }
  if (cmd === 'edit.cut' || cmd === 'edit.copy' || cmd === 'edit.paste') {
    // On a graph, with no text being typed, Copy puts the whole graph on the clipboard.
    if (cmd === 'edit.copy' && graphId && !inTextField()) {
      runCommand('file.copyGraph');
      return true;
    }
    // Otherwise act on what has the focus: a typed text, or the selected cells of a data table.
    void window.gs.editCommand(cmd.slice(5) as 'cut' | 'copy' | 'paste');
    return true;
  }
  if (cmd === 'file.copyGraph' || cmd === 'file.copyPicture') {
    const g = needGraph();
    if (!g) return true;
    void copyGraphImage(p.graphs[g], graphTable(p.tables, p.graphs[g])!, cmd === 'file.copyPicture')
      .then((kind) => showToast(kind === 'picture and vector' ? 'Graph copied. In PowerPoint or Word, Paste Special offers it as a picture (PNG) or as a vector graphic (SVG).' : 'Graph copied to the clipboard as a picture.'))
      .catch((e) => showToast(`Copy failed: ${(e as Error).message}`, 'error'));
    return true;
  }
  if (cmd === 'file.pagePortrait' || cmd === 'file.pageLandscape') {
    if (!graphId) {
      showToast('Select a graph first.');
      return true;
    }
    const o = cmd === 'file.pageLandscape' ? 'landscape' : 'portrait';
    edit(o === 'landscape' ? 'Landscape page' : 'Portrait page', (d) => void (d.graphs[graphId].pageOrientation = o));
    showToast(`${p.graphs[graphId].name} prints on a ${o} page.`);
    return true;
  }
  if (cmd === 'view.rulers') {
    const on = localStorage.getItem('gs.rulers') !== '1';
    localStorage.setItem('gs.rulers', on ? '1' : '0');
    useStore.setState({ rulers: on });
    return true;
  }
  if (cmd === 'view.clearGuides') {
    if (graphId) edit('Remove guides', (d) => void delete d.graphs[graphId].guides);
    return true;
  }
  if (cmd === 'file.print' && s.active && p.layouts?.[s.active]) {
    printLayout(s.active);
    return true;
  }
  if (cmd === 'file.print' || cmd === 'file.printAll') {
    const ids = cmd === 'file.printAll' ? p.order.filter((id) => p.graphs[id]) : graphId ? [graphId] : [];
    if (!ids.length) {
      showToast(cmd === 'file.print' ? 'Select a graph to print.' : 'There are no graphs to print.');
      return true;
    }
    const pages = ids.map((id) => ({ svg: graphSvg(p.graphs[id], graphTable(p.tables, p.graphs[id])!).svg, landscape: p.graphs[id].pageOrientation === 'landscape' }));
    void window.gs.printSvgs({ pages }).then((r) => r !== 'printed' && r !== 'cancelled' && showToast(`Printing failed: ${r}`, 'error'));
    return true;
  }
  if (cmd === 'draw.insetGraph') {
    const g = needGraph();
    if (g) openDialog({ kind: 'insetGraph', graphId: g });
    return true;
  }
  if (cmd === 'draw.picture') {
    const g = needGraph();
    if (!g) return true;
    void (async () => {
      const f = await window.gs.pickImage();
      if (!f) return;
      try {
        const pic = await pictureUrl(f.name, f.bytes);
        const k = Math.min(1, 300 / Math.max(pic.w, pic.h));
        const d: Drawing = { id: newId(), kind: 'image', x: 30, y: 30, x2: 30 + Math.round(pic.w * k), y2: 30 + Math.round(pic.h * k), src: pic.url, color: '#222222', width: 0 };
        edit('Insert picture', (pp) => {
          const gg = pp.graphs[g];
          gg.drawings = [...(gg.drawings ?? []), d];
        });
        selectDrawing({ graphId: g, id: d.id });
      } catch (e) {
        showToast(`Could not read ${f.name}: ${(e as Error).message}`, 'error');
      }
    })();
    return true;
  }
  if (cmd.startsWith('write.info:')) {
    const g = needGraph();
    const f = INFO[cmd.slice('write.info:'.length)];
    if (g && f) addText(g, f(p, g));
    return true;
  }
  if (cmd.startsWith('write.special:')) {
    const ch = cmd.slice('write.special:'.length);
    const sel = s.drawSel;
    const d = sel ? p.graphs[sel.graphId]?.drawings?.find((x) => x.id === sel.id) : undefined;
    if (sel && d?.kind === 'text') {
      edit('Insert character', (pp) => {
        const t = pp.graphs[sel.graphId].drawings?.find((x) => x.id === sel.id);
        if (t) t.text = (t.text ?? '') + ch;
      });
    } else {
      const g = needGraph();
      if (g) addText(g, ch, { fontSize: 14 });
    }
    return true;
  }
  if (cmd === 'write.results' || cmd === 'write.resultsFixed') {
    const g = needGraph();
    if (!g) return true;
    const t = p.graphs[g].tableId;
    // Analyses of this graph's data; generators (simulations, plot a function) do not analyze it.
    const an = p.order.map((id) => p.analyses[id]).filter((a) => a && a.tableId === t && s.results[a.id]?.result && analysisDef(a.type).minSets > 0);
    const a = an[an.length - 1];
    if (!a) {
      showToast('Analyze the data of this graph first; then its results can be pasted here.');
      return true;
    }
    const lines = resultLines(a.id) ?? [a.name];
    // Live by default: the table follows the analysis when the data change. "Fixed" pastes a copy.
    addText(g, lines.join('\n'), { fontSize: 10, box: true, boxFill: '#ffffff', ...(cmd === 'write.results' ? { live: { analysisId: a.id } } : {}) });
    return true;
  }
  if (cmd.startsWith('family.')) {
    if (!tableId) {
      showToast('Select a sheet first.');
      return true;
    }
    const what = cmd.slice('family.'.length);
    if (what === 'table') setActive(tableId);
    else if (what === 'graph') {
      const g = p.order.find((id) => p.graphs[id]?.tableId === tableId);
      if (g) setActive(g);
      else showToast('This data table has no graph yet.');
    } else if (what === 'results') {
      const a = p.order.find((id) => p.analyses[id]?.tableId === tableId);
      if (a) setActive(a);
      else showToast('This data table has not been analyzed yet.');
    } else if (what === 'newGraph') addGraphOf(tableId);
    else if (what === 'analyze') openDialog({ kind: 'analyze', tableId });
    else if (what === 'duplicate') duplicateSheet(tableId);
    return true;
  }
  if (cmd.startsWith('help.')) {
    const what = cmd.slice('help.'.length);
    if (what === 'about') void window.gs.info().then((i) => showToast(`GraphStat ${i.version} (${i.platform}). Statistics and graphs for science.`));
    else if (what === 'shortcuts')
      showToast('Ctrl+N new · Ctrl+O open · Ctrl+S save · Ctrl+T new table · Ctrl+R analyze · Ctrl+E export · Ctrl+Z undo · Ctrl+Y redo · Delete removes the selected object · arrows nudge it');
    else if (what === 'releases' || what === 'issues' || what === 'repo') void window.gs.openLink(what);
    return true;
  }
  return false;
}

/** Save the active analysis as a runnable Python script with its data (0.23). */
async function exportPythonScript(active: Id | null) {
  const s = useStore.getState();
  const a = active ? s.project.analyses[active] : undefined;
  if (!a) return showToast('Open a results sheet first: the script reproduces that analysis.', 'error');
  if (a.type === 'batchSummary') return showToast('This summary is computed in the app and has no Python script.', 'error');
  const { version } = await window.gs.info();
  const bytes = pythonScriptZip(s.project, a, s.results[a.id]?.result, version);
  const where = await window.gs.exportSave({ defaultName: `${scriptFileName(a)}.zip`, ext: 'zip', bytes });
  if (where) showToast(`Saved ${where}. Unzip it and run analysis.py with Python.`);
}

/**
 * Add significance brackets to a graph, comparing every pair, each group with the first (control),
 * or neighbours only. With two groups a t test does it; with more, a one-way ANOVA with Tukey or
 * Dunnett. An existing analysis of the same kind is reused and its follow-up test changed if needed.
 */
function pairwiseFor(graphId: Id, mode: 'all' | 'control' | 'adjacent') {
  const s = useStore.getState();
  const p = s.project;
  const graph = p.graphs[graphId];
  const table = p.tables[graph.tableId];
  const raw = table.yFormat === 'raw';
  const sets = graph.dataSetIds.filter((id) => table.dataSets.some((d) => d.id === id && d.sub.some((c) => c.some((v) => v !== null))));
  if (sets.length < 2) return showToast('The graph needs two or more data sets with values to compare.');
  if (!['column', 'multivar'].includes(table.kind)) return showToast('Pairwise comparisons are drawn on column graphs. For nested data run a nested ANOVA.');
  const type: AnalysisType = sets.length === 2 ? 'ttest' : 'anova1';
  if (!raw && !formatHasN(table.yFormat)) return showToast('Comparisons from summary data need N. Use a table format with mean, SD (or SEM or %CV) and N.');
  const params: Record<string, unknown> =
    type === 'ttest' ? {} : mode === 'control' ? { posttest: 'dunnett', compare: 'control', control: 0 } : { posttest: 'tukey', compare: 'all' };
  const same = (a: { type: string; dataSetIds: Id[]; tableId: Id }) => a.tableId === table.id && a.type === type && a.dataSetIds.length === sets.length && a.dataSetIds.every((id, i) => id === sets[i]);
  let id = Object.values(p.analyses).find(same)?.id;
  // Neighbours only: hide every comparison of groups that are not next to each other.
  const hidden: string[] = [];
  if (mode === 'adjacent') for (let i = 0; i < sets.length; i++) for (let j = i + 2; j < sets.length; j++) hidden.push(`${i}:${j}`);
  edit('Add pairwise comparisons', (d) => {
    if (!id) {
      id = newId();
      d.analyses[id] = { id, name: uniqueName(analysisName(type, table, params)), type, tableId: table.id, dataSetIds: sets, params: { ...analysisDef(type).defaults, ...params } };
      d.order.push(id);
    } else if (type === 'anova1') Object.assign(d.analyses[id].params, params);
    const g = d.graphs[graphId];
    g.stars = { ...(g.stars ?? { show: 'significant', label: 'stars', fontSize: 14 }), analysisId: id!, hidden };
  });
  showToast(type === 'ttest' ? 'Brackets from a t test of the two groups.' : mode === 'control' ? "Brackets from one-way ANOVA with Dunnett's test: each group against the first." : mode === 'adjacent' ? 'Brackets from one-way ANOVA with Tukey: neighbouring groups only.' : 'Brackets from one-way ANOVA with Tukey: every pair of groups.');
}

/** Results that are data (Transform, Normalize, Frequency distribution…): make them a new data table with its own graph. */
export function graphResultTable(analysisId: Id) {
  const s = useStore.getState();
  const a = s.project.analyses[analysisId];
  const t = s.results[analysisId]?.result?.values?.table as
    | {
        kind: 'xy' | 'grouped' | 'column' | 'contingency' | 'multivar';
        x?: (number | null)[];
        xTitle?: string;
        rowTitles?: (string | null)[];
        columns: { title: string; reps?: (number | null)[][]; values?: (number | null)[]; text?: (string | null)[] | null }[];
      }
    | undefined;
  if (!a || !t || !t.columns?.length) {
    showToast('These results have no table to graph yet.');
    return;
  }
  const name = uniqueName(a.type === 'outliers' ? `${s.project.tables[a.tableId]?.name ?? 'Data'} without outliers` : a.name.replace(/ of /, ': '));
  const reps = Math.max(1, ...t.columns.map((c) => c.reps?.length ?? 1));
  const cols = t.columns.map((c) => ({ title: c.title, values: c.reps ?? [c.values ?? []] }));
  let table: DataTable;
  if (t.kind === 'multivar')
    table = makeMultivarTable(name, t.columns.map((c) => ({ title: c.title, values: (c.values ?? c.reps?.[0] ?? []).map((v, i) => (c.text?.[i] ? c.text[i] : v)) })));
  else if (t.kind === 'contingency')
    table = makeContingencyTable(name, t.rowTitles ?? [], t.columns.map((c) => ({ title: c.title, counts: c.reps?.[0] ?? c.values ?? [] })));
  else if (t.kind === 'xy') table = makeXYTable(name, 'raw', reps, t.x ?? [], cols, t.xTitle ?? 'X');
  else if (t.kind === 'grouped') table = makeGroupedTable(name, 'raw', reps, t.rowTitles ?? [], cols);
  else table = makeTable(name, 'raw', cols.map((c) => ({ title: c.title, values: [c.values.flat()] })));
  if (t.rowTitles && (table.kind === 'column' || table.kind === 'multivar')) table.rowTitles = [...t.rowTitles, ...Array(Math.max(0, table.rowCount - t.rowTitles.length)).fill(null)].slice(0, table.rowCount);
  addTable(table);
  const g = Object.values(useStore.getState().project.graphs).find((x) => x.tableId === table.id);
  if (g) {
    if (a.type === 'freq')
      edit('Histogram style', (p) => {
        p.graphs[g.id].type = 'xySpikes';
      });
    setActive(g.id);
  }
}

/**
 * ELISA assistant (0.24): adds the long table of wells and its standard curve analysis, then, once
 * the results are in, a "Concentration by group" table with its graph and a t test or ANOVA.
 */
export function addElisa(table: DataTable, params: Record<string, unknown>, opts: { groupGraph: boolean }) {
  const units = typeof params.units === 'string' && params.units.trim() ? ` (${params.units.trim()})` : '';
  return addAssay('elisa', table, params, { groupGraph: opts.groupGraph, graphName: 'Concentration by group', yTitle: `Concentration${units}` });
}

/**
 * Adds a lab assay's table and runs its analysis (0.24 ELISA, 0.25 other helpers). With groupGraph,
 * the group results become a table and graph of their own, with a t test or ANOVA on them.
 * The Y title comes from yTitle, else from the result's values.yTitle.
 */
export function addAssay(type: AnalysisType, table: DataTable, params: Record<string, unknown>, opts: { groupGraph: boolean; graphName: string; yTitle?: string; follow?: { type: AnalysisType; params: Record<string, unknown> }; logX?: boolean }) {
  edit(`New table ${table.name}`, (p) => {
    p.tables[table.id] = table;
    p.order.push(table.id);
  });
  const aid = addAnalysis(type, table.id, table.dataSets.map((d) => d.id), params);
  if (!opts.groupGraph) return aid;
  let done = false;
  const unsub = useStore.subscribe((s) => {
    const r = s.results[aid];
    if (done || !r || r.status === 'running' || r.status === 'stale') return;
    done = true;
    queueMicrotask(() => {
      unsub();
      if (r.status !== 'ok') return;
      const t = r.result?.values?.table as { columns?: { values?: unknown[]; reps?: unknown[][] }[] } | undefined;
      const cols = (t?.columns ?? []).filter((c) => (c.values?.length ?? c.reps?.[0]?.length ?? 0) > 0);
      if (!cols.length) return;
      const before = new Set(Object.keys(useStore.getState().project.tables));
      graphResultTable(aid);
      const st = useStore.getState();
      const nt = Object.values(st.project.tables).find((x) => !before.has(x.id));
      if (!nt) return;
      const name = uniqueName(`${opts.graphName}: ${table.name}`);
      const g = Object.values(st.project.graphs).find((x) => x.tableId === nt.id);
      const yTitle = opts.yTitle ?? (typeof r.result?.values?.yTitle === 'string' ? (r.result.values.yTitle as string) : '');
      edit('Name the group table', (p) => {
        p.tables[nt.id].name = name;
        if (g) {
          p.graphs[g.id].name = name;
          p.graphs[g.id].title = opts.graphName;
          if (yTitle) {
            p.graphs[g.id].y.title = yTitle;
            delete p.graphs[g.id].y.autoTitle;
          }
        }
      });
      if (opts.follow) {
        const tbl = useStore.getState().project.tables[nt.id];
        addAnalysis(opts.follow.type, nt.id, tbl.dataSets.map((d) => d.id), opts.follow.params, false);
        if (g) setActive(g.id);
        return;
      }
      const usable = cols.filter((c) => (c.values?.length ?? 0) >= 2).length;
      if (params.compare !== 'none' && usable >= 2 && cols.length >= 2) {
        const tbl = useStore.getState().project.tables[nt.id];
        addAnalysis(cols.length === 2 ? 'ttest' : 'anova1', nt.id, tbl.dataSets.map((d) => d.id), {}, false);
      }
      if (g) setActive(g.id);
    });
  });
  return aid;
}

/** Opens an example of the sample data gallery as a new table; with analyze, the Analyze dialog follows with its analysis picked. */
export function openSample(id: string, analyze: boolean) {
  const s = findSample(id);
  if (!s) return;
  const t = s.build();
  t.name = uniqueName(t.name);
  addTable(t, SAMPLE_GRAPH[id]);
  if (analyze && s.analysis) runCommand(`analyze.pick:${SAMPLE_PICK[id] ?? s.analysis}`);
}
