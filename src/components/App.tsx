import { useEffect, useState, type PointerEvent as RPointerEvent } from 'react';
import { DataChecksDialog, GraphTemplatesDialog, SearchDialog } from './dialogs/ProjectTools';
import { DatesDialog } from './dialogs/Stage27';
import { SheetsDialog } from './dialogs/Stage27b';
import { ProjectCheckDialog } from './dialogs/Stage27c';
import { AnnotationsDialog, BigFileDialog, WriteupDialog } from './dialogs/Stage29';
import { JournalTableDialog, ReanalyseDialog, SmallMultiplesDialog } from './dialogs/Stage30';
import { FilterDialog, GraphStyleDialog, NumberingDialog } from './dialogs/Stage31';
import { CaptionDialog } from './dialogs/Stage28b';
import { StartTemplateDialog } from './dialogs/Stage28c';
import { WorkflowDialog } from './dialogs/Stage28d';
import { DataToolsDialog } from './dialogs/DataTools';
import { openDialog, sheetKind, useStore } from '../model/store';
import { SheetNotes } from './SheetNotes';
import { startLinks } from '../file/links';
import { startCli } from '../file/cli';
import { Navigator, TableSheet, ResultsSheet, GraphSheet } from './Views';
import { Ribbon } from './Ribbon';
import { ImportDialog } from './dialogs/ImportDialog';
import { NewTableDialog } from './dialogs/NewTableDialog';
import { AnalyzeDialog } from './dialogs/AnalyzeDialog';
import { ParamsDialog } from './dialogs/ParamsDialog';
import { FormatObjectDialog } from './dialogs/FormatObject';
import { MagicDialog } from './dialogs/Magic';
import { PowerDialog, GraphStylesDialog } from './dialogs/Stage15';
import { PrismImportDialog } from './dialogs/Stage16';
import { HistoryDialog, InsetGraphDialog, ShortcutsDialog } from './dialogs/Stage17';
import { FindReplaceDialog, FormatTableDialog, LibraryDialog, PreferencesDialog, ReplaceDataSetDialog, SaveMethodDialog, SaveTemplateDialog } from './dialogs/Stage13';
import { LayoutSheet } from './LayoutSheet';
import { InfoSheet } from './InfoSheet';
import { ScriptSheet } from './ScriptSheet';
import { CompareDialog } from './dialogs/Stage32';
import { ColorSchemeDialog, DefineSchemeDialog, FormatPointDialog, FormatTablePointsDialog, ExportDialog, FormatAxesDialog, FormatGraphDialog, GraphTypeDialog, NewGraphDialog, PairwiseDialog } from './dialogs/GraphDialogs';
import { runCommand, guardUnsaved } from '../actions';
import { CommandPalette, CvdBanner, CvdFilters, PlateDialog, WhichTestDialog } from './dialogs/Stage21';
import { CleaningDialog, PasteDialog, VersionsDialog } from './dialogs/Stage22';
import { AuditDialog, HelpDialog, TourDialog } from './dialogs/Stage23';
import { ElisaDialog, GalleryDialog } from './dialogs/Stage24';
import { AssayDialog, FigureCheckDialog } from './dialogs/Stage25';
import { ImportFolderDialog, ProjectSummaryDialog } from './dialogs/Stage25b';
import { CellTintDialog, RScriptDialog } from './dialogs/Stage33';
import { SummariseDialog } from './dialogs/Stage34';
import { discardRecovery, openPath, recover, recoverable, save, startAutosave } from '../file/io';

function Welcome() {
  const [recent, setRecent] = useState<{ path: string; name: string; folder: string; mtime: number }[]>([]);
  useEffect(() => {
    let live = true;
    window.gs
      .recentList?.()
      .then((r) => live && setRecent(r.slice(0, 8)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="welcome">
      <div className="welcome-card">
        <div className="logo" />
        <h1>GraphStat</h1>
        <p className="muted">Statistics and scientific graphs. Enter data, analyze it, and make figures that update when the data changes.</p>
        <div className="welcome-buttons">
          <button className="btn primary big" onClick={() => openDialog({ kind: 'newTable' })}>
            New data table…
          </button>
          <button className="btn big" onClick={() => runCommand('file.open')}>
            Open project…
          </button>
        </div>
        <button className="btn welcome-template" onClick={() => openDialog({ kind: 'startTemplate' })}>
          Start from a template
        </button>
        <button className="btn welcome-gallery" onClick={() => openDialog({ kind: 'gallery' })}>
          Browse the sample data gallery
        </button>
        {!localStorage.getItem('gs.tourDone') && (
          <button className="btn welcome-tour" onClick={() => openDialog({ kind: 'tour' })}>
            New here? Take the 1-minute tour
          </button>
        )}
        {recent.length > 0 && (
          <div className="welcome-recent">
            <div className="side-head">Recent projects</div>
            {recent.map((r) => (
              <button key={r.path} className="recent-item" title={r.path} onClick={async () => (await guardUnsaved()) && openPath(r.path)}>
                <span className="recent-name">{r.name}</span>
                <span className="recent-folder muted">{r.folder}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DialogHost() {
  const d = useStore((s) => s.dialog);
  if (!d) return null;
  switch (d.kind) {
    case 'newTable':
      return <NewTableDialog />;
    case 'analyze':
      return <AnalyzeDialog tableId={d.tableId} pick={d.pick} />;
    case 'params':
      return <ParamsDialog key={d.analysisId ?? d.draft?.type} analysisId={d.analysisId} draft={d.draft} />;
    case 'graphType':
      return <GraphTypeDialog graphId={d.graphId} />;
    case 'formatGraph':
      return <FormatGraphDialog graphId={d.graphId} dataSetId={d.dataSetId} tab={d.tab} />;
    case 'import':
      return <ImportDialog file={d.file} />;
    case 'formatAxes':
      return <FormatAxesDialog graphId={d.graphId} tab={d.tab} />;
    case 'export':
      return <ExportDialog graphId={d.graphId} />;
    case 'newGraph':
      return <NewGraphDialog />;
    case 'pairwise':
      return <PairwiseDialog graphId={d.graphId} tab={d.tab} />;
    case 'colorScheme':
      return <ColorSchemeDialog graphId={d.graphId} />;
    case 'defineScheme':
      return <DefineSchemeDialog graphId={d.graphId} />;
    case 'formatPoint':
      return <FormatPointDialog key={`${d.dataSetId}:${d.row}`} graphId={d.graphId} dataSetId={d.dataSetId} row={d.row} />;
    case 'formatPoints':
      return <FormatTablePointsDialog tableId={d.tableId} points={d.points} />;
    case 'drawing':
      return <FormatObjectDialog key={d.drawingId} graphId={d.graphId} drawingId={d.drawingId} />;
    case 'magic':
      return <MagicDialog graphId={d.graphId} />;
    case 'formatTable':
      return <FormatTableDialog tableId={d.tableId} />;
    case 'replaceDataSet':
      return <ReplaceDataSetDialog graphId={d.graphId} dataSetId={d.dataSetId} />;
    case 'prefs':
      return <PreferencesDialog />;
    case 'saveTemplate':
      return <SaveTemplateDialog />;
    case 'fromTemplate':
      return <LibraryDialog kind="template" />;
    case 'saveMethod':
      return <SaveMethodDialog tableId={d.tableId} />;
    case 'applyMethod':
      return <LibraryDialog kind="method" tableId={d.tableId} />;
    case 'findReplace':
      return <FindReplaceDialog tableId={d.tableId} />;
    case 'power':
      return <PowerDialog />;
    case 'prismImport':
      return <PrismImportDialog fileName={d.fileName} data={d.data} />;
    case 'insetGraph':
      return <InsetGraphDialog graphId={d.graphId} />;
    case 'history':
      return <HistoryDialog />;
    case 'search':
      return <SearchDialog />;
    case 'graphTemplates':
      return <GraphTemplatesDialog graphId={d.graphId} />;
    case 'dataChecks':
      return <DataChecksDialog tableId={d.tableId} />;
    case 'dataTools':
      return <DataToolsDialog tool={d.tool} tableId={d.tableId} />;
    case 'dates':
      return <DatesDialog tableId={d.tableId} />;
    case 'sheets':
      return <SheetsDialog />;
    case 'projectCheck':
      return <ProjectCheckDialog />;
    case 'caption':
      return <CaptionDialog sheetId={d.sheetId} />;
    case 'annotations':
      return <AnnotationsDialog graphId={d.graphId} />;
    case 'writeup':
      return <WriteupDialog />;
    case 'bigFile':
      return <BigFileDialog />;
    case 'reanalyse':
      return <ReanalyseDialog />;
    case 'smallMultiples':
      return <SmallMultiplesDialog />;
    case 'journalTable':
      return <JournalTableDialog />;
    case 'rowFilter':
      return <FilterDialog analysisId={d.analysisId} graphId={d.graphId} />;
    case 'numbering':
      return <NumberingDialog />;
    case 'compare':
      return <CompareDialog />;
    case 'rscript':
      return <RScriptDialog analysisId={d.analysisId} />;
    case 'cellTint':
      return <CellTintDialog tableId={d.tableId} />;
    case 'summarise':
      return <SummariseDialog tableId={d.tableId} />;
    case 'graphStyle2':
      return <GraphStyleDialog graphId={d.graphId} />;
    case 'startTemplate':
      return <StartTemplateDialog />;
    case 'workflow':
      return <WorkflowDialog tableId={d.tableId} />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'graphStyles':
      return <GraphStylesDialog graphId={d.graphId} />;
    case 'plate':
      return <PlateDialog />;
    case 'elisa':
      return <ElisaDialog />;
    case 'assay':
      return <AssayDialog type={d.type} />;
    case 'importFolder':
      return <ImportFolderDialog folder={d.folder} files={d.files} more={d.more} />;
    case 'summary':
      return <ProjectSummaryDialog />;
    case 'figureCheck':
      return <FigureCheckDialog layoutId={d.layoutId} />;
    case 'gallery':
      return <GalleryDialog />;
    case 'whichTest':
      return <WhichTestDialog />;
    case 'palette':
      return <CommandPalette />;
    case 'pasteSpecial':
      return <PasteDialog />;
    case 'cleaning':
      return <CleaningDialog tableId={d.tableId} />;
    case 'versions':
      return <VersionsDialog />;
    case 'audit':
      return <AuditDialog />;
    case 'help':
      return <HelpDialog page={d.page} />;
    case 'tour':
      return <TourDialog />;
  }
}

function Toast() {
  const toast = useStore((s) => s.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), toast.kind === 'error' ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || !visible) return null;
  return (
    <div className={`toast ${toast.kind}`} role="status" onClick={() => setVisible(false)}>
      {toast.text}
    </div>
  );
}

function RecoveryBanner() {
  const [item, setItem] = useState<{ id: string; mtime: number } | null>(null);
  useEffect(() => {
    recoverable().then(setItem);
  }, []);
  if (!item) return null;
  return (
    <div className="banner">
      GraphStat found unsaved work from {new Date(item.mtime).toLocaleString()}.
      <button className="btn small primary" onClick={() => recover(item.id).then(() => setItem(null))}>
        Recover it
      </button>
      <button className="btn small" onClick={() => discardRecovery(item.id).then(() => setItem(null))}>
        Discard
      </button>
    </div>
  );
}

export function App() {
  const active = useStore((s) => s.active);
  const cvd = useStore((s) => s.cvd);
  const project = useStore((s) => s.project);
  const dirty = useStore((s) => s.dirty);
  const kind = active ? sheetKind(project, active) : null;

  useEffect(() => {
    window.gs.setTitle(`${project.title}${dirty ? ' •' : ''} - GraphStat`);
  }, [project.title, dirty]);

  useEffect(() => {
    startAutosave();
    const offLinks = startLinks();
    const offCli = startCli();
    const offMenu = window.gs.onMenu((cmd) => runCommand(cmd));
    const offOpen = window.gs.onOpenPath(async (p) => {
      if (await guardUnsaved()) openPath(p);
    });
    const offClose = window.gs.onRequestClose(async () => {
      const s = useStore.getState();
      const answer = await window.gs.confirmClose({ dirty: s.dirty && s.project.order.length > 0, title: s.project.title });
      if (answer === 'cancel') return;
      if (answer === 'save' && !(await save(false))) return;
      await window.gs.autosaveClear(s.project.id);
      window.gs.closeNow();
    });
    return () => {
      offCli?.();
      offMenu();
      offLinks();
      offOpen();
      offClose();
    };
  }, []);

  return (
    <div className="app">
      <Ribbon />
      <RecoveryBanner />
      <CvdBanner />
      <div className={`workspace ${cvd !== 'none' ? `cvd-${cvd}` : ''}`}>
        <Navigator />
        <NavSplitter />
        <main className="main">
          {kind === 'table' && <TableSheet id={active!} />}
          {kind === 'analysis' && <ResultsSheet key={active!} id={active!} />}
          {kind === 'graph' && <GraphSheet id={active!} />}
          {kind === 'layout' && <LayoutSheet key={active!} id={active!} />}
          {kind === 'info' && <InfoSheet key={active!} id={active!} />}
          {kind === 'script' && <ScriptSheet key={active!} id={active!} />}
          {!kind && <Welcome />}
          {kind && <SheetNotes key={`n-${active}`} id={active!} />}
        </main>
      </div>
      <DialogHost />
      <Toast />
      <CvdFilters />
    </div>
  );
}

/** Drag to make the sheet list wider or narrower (0.18); the width is kept between sessions. */
function NavSplitter() {
  useEffect(() => {
    const w = Number(localStorage.getItem('gs.navWidth'));
    if (w) document.documentElement.style.setProperty('--nav-w', `${w}px`);
  }, []);
  const down = (e: RPointerEvent) => {
    e.preventDefault();
    const move = (m: PointerEvent) => {
      const w = Math.round(Math.max(140, Math.min(window.innerWidth * 0.45, m.clientX)));
      document.documentElement.style.setProperty('--nav-w', `${w}px`);
      localStorage.setItem('gs.navWidth', String(w));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return <div className="nav-split" role="separator" aria-orientation="vertical" title="Drag to resize the sheet list" onPointerDown={down} />;
}
