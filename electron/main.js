// GraphStat main process: window, menus, files and exports.
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, clipboard, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');

const APP_DIR = path.join(__dirname, '..', 'dist-app');
// Tests run with their own settings folder so they never touch real autosaves.
if (process.env.GS_USER_DATA) app.setPath('userData', process.env.GS_USER_DATA);
// 0.34: the app was called "Graph stat" until now, and its settings folder was named after it.
// On the first run under the new name, bring the old settings, recent files and autosaves across.
(() => {
  try {
    const nodeFs = require('node:fs');
    const now = app.getPath('userData');
    const before = path.join(path.dirname(now), 'Graph stat');
    if (process.env.GS_USER_DATA || now === before) return;
    if (!nodeFs.existsSync(before) || nodeFs.existsSync(path.join(now, 'recent.json'))) return;
    nodeFs.mkdirSync(now, { recursive: true });
    for (const name of nodeFs.readdirSync(before)) {
      const to = path.join(now, name);
      if (nodeFs.existsSync(to)) continue;
      nodeFs.cpSync(path.join(before, name), to, { recursive: true });
    }
  } catch {
    // A failed copy is not worth stopping the app for: it starts fresh instead.
  }
})();
const SCHEME = 'app';
const HOST = 'graphstat';
const isMac = process.platform === 'darwin';

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function serveApp() {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return new Response('Not found', { status: 404 });
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const res = await net.fetch(pathToFileURL(file).toString());
      const type = MIME[path.extname(file).toLowerCase()];
      if (!type) return res;
      return new Response(res.body, { status: res.status, headers: { 'content-type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// ---------- recent files ----------
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');
async function readRecent() {
  try {
    return JSON.parse(await fs.readFile(recentFile(), 'utf8'));
  } catch {
    return [];
  }
}
async function addRecent(p) {
  const list = (await readRecent()).filter((x) => x !== p);
  list.unshift(p);
  await fs.writeFile(recentFile(), JSON.stringify(list.slice(0, 10)));
  if (isMac || process.platform === 'win32') app.addRecentDocument(p);
  buildMenu();
}

const autosaveDir = () => path.join(app.getPath('userData'), 'autosave');

// ---------- windows ----------
const windows = new Set();
let pendingOpen = [];

function createWindow(openPath) {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'GraphStat',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    backgroundColor: '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  windows.add(win);
  win.forceClose = false;
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) e.preventDefault();
  });
  win.on('close', async (e) => {
    if (win.forceClose) return;
    e.preventDefault();
    win.webContents.send('app:request-close');
  });
  win.on('closed', () => windows.delete(win));
  win.loadURL(`${SCHEME}://${HOST}/index.html`);
  if (openPath) win.webContents.once('did-finish-load', () => win.webContents.send('file:open-path', openPath));
  return win;
}

function focused() {
  return BrowserWindow.getFocusedWindow() || [...windows][0];
}

function send(cmd) {
  const win = focused();
  if (win) win.webContents.send('menu:command', cmd);
}

// ---------- menu ----------
const SCHEME_MENU = [
  ['harbor', 'Harbor (default)'],
  ['mono', 'Black and White'],
  ['gray', 'Grayscale'],
  ['colors', 'Colors'],
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['solid', 'Solid bars'],
  ['pastel', 'Pastel'],
  [null],
  ['okabe', 'Colorblind Safe 1'],
  ['tolBright', 'Colorblind Safe 2'],
  ['tolMuted', 'Colorblind Safe 3'],
  [null],
  ['viridis', 'Viridis'],
  ['magma', 'Magma'],
  ['inferno', 'Inferno'],
  ['plasma', 'Plasma'],
  [null],
  ['colors-semi', 'Colors (semi-transparent)'],
  ['viridis-semi', 'Viridis (semi-transparent)'],
  ['magma-semi', 'Magma (semi-transparent)'],
  ['inferno-semi', 'Inferno (semi-transparent)'],
  ['plasma-semi', 'Plasma (semi-transparent)'],
];
// ---------- custom keyboard shortcuts (0.17) ----------
const shortcutsFile = () => path.join(app.getPath('userData'), 'shortcuts.json');
async function readShortcuts() {
  try {
    const v = JSON.parse(await fs.readFile(shortcutsFile(), 'utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
/** Every menu command with its built-in and current shortcut, filled in as the menu is built. */
let menuCommands = [];

async function buildMenu() {
  const recent = await readRecent();
  const custom = await readShortcuts();
  const seen = new Map();
  const item = (label, cmd, accelerator, extra = {}) => {
    const current = Object.prototype.hasOwnProperty.call(custom, cmd) ? custom[cmd] || undefined : accelerator;
    if (!seen.has(cmd)) seen.set(cmd, { cmd, label: label.replace(/…$/, ''), builtIn: accelerator || '', current: current || '' });
    return { label, accelerator: current, click: () => send(cmd), ...extra };
  };
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              item('Preferences…', 'edit.prefs', 'Cmd+,'),
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        item('New Project', 'file.new', 'CmdOrCtrl+N'),
        item('New Project from Template…', 'file.startTemplate'),
        item('New Project from a Saved Template…', 'file.fromTemplate'),
        item('Open…', 'file.open', 'CmdOrCtrl+O'),
        {
          label: 'Open Recent',
          submenu: recent.length
            ? recent.map((p) => ({ label: p, click: () => focused()?.webContents.send('file:open-path', p) }))
            : [{ label: 'No recent projects', enabled: false }],
        },
        { type: 'separator' },
        item('Save', 'file.save', 'CmdOrCtrl+S'),
        item('Save As…', 'file.saveAs', 'CmdOrCtrl+Shift+S'),
        item('Project Versions…', 'file.versions'),
        item('Save as Template…', 'file.saveTemplate'),
        { type: 'separator' },
        item('Import Data (CSV, Excel, SPSS, Stata, SAS, Prism)…', 'file.import', 'CmdOrCtrl+I'),
        item('Import Folder (every file as a table)…', 'file.importFolder'),
        item('Export All Results to Excel…', 'file.exportResultsXlsx'),
        item('Export Analysis as Python Script…', 'file.exportPython'),
        item('Export Report as PDF…', 'file.exportReportPdf'),
        item('Export Report as Word (DOCX)…', 'file.exportReportWord'),
        item('Draft Write-up…', 'file.writeup'),
        item('Open a Large Text File…', 'file.bigFile'),
        item('Run Again on New Data…', 'file.reanalyse'),
        item('Table for a Journal…', 'file.journalTable'),
        item('Export as an R Script…', 'file.rscript'),
        item('Figure and Table Numbers…', 'file.numbering'),
        item('Compare Two Projects…', 'file.compare'),
        item('Export Report as Web Page (HTML)…', 'file.exportReportHtml'),
        item('Export Graph…', 'file.export', 'CmdOrCtrl+E'),
        { type: 'separator' },
        {
          label: 'Page Orientation',
          submenu: [item('Portrait', 'file.pagePortrait'), item('Landscape', 'file.pageLandscape')],
        },
        item('Print Graph or Layout…', 'file.print', 'CmdOrCtrl+P'),
        item('Print All Graphs…', 'file.printAll'),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'edit.undo', 'CmdOrCtrl+Z'),
        item('Redo', 'edit.redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
        { type: 'separator' },
        { role: 'cut' },
        item('Copy', 'edit.copy', 'CmdOrCtrl+C'),
        { role: 'paste' },
        { role: 'selectAll' },
        item('Copy Graph', 'file.copyGraph', 'CmdOrCtrl+Shift+C'),
        item('Copy Graph as Picture Only', 'file.copyPicture'),
        { type: 'separator' },
        item('Exclude / Include Values', 'edit.exclude', 'CmdOrCtrl+Shift+E'),
        item('Clear Selection', 'edit.clear'),
        item('Find and Replace…', 'edit.find', 'CmdOrCtrl+F'),
        item('Search the Project…', 'view.search', 'CmdOrCtrl+Shift+F'),
        { type: 'separator' },
        item('Rename Sheet', 'sheet.rename'),
        item('Manage Sheets…', 'sheet.manage'),
        item('Delete Sheet', 'sheet.delete'),
        ...(isMac ? [] : [{ type: 'separator' }, item('Preferences…', 'edit.prefs', 'Ctrl+,')]),
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        item('Rulers and Guides', 'view.rulers'),
        item('Remove Guides from This Graph', 'view.clearGuides'),
        { type: 'separator' },
        item('Sheet Notes', 'view.notes', 'CmdOrCtrl+Shift+M'),
        item('Project Check…', 'view.check'),
        item('Column Statistics Under the Table', 'view.colStats'),
        item('Undo History…', 'view.history'),
        item('Data Change Log…', 'view.audit'),
        item('Project Summary…', 'view.summary'),
        item('Dark Theme', 'view.darkTheme'),
        item('Keyboard Shortcuts…', 'view.shortcuts'),
        item('Command Search…', 'view.palette', 'CmdOrCtrl+K'),
        {
          label: 'Colour-blind Check',
          submenu: [
            item('Deuteranopia (green-blind)', 'view.cvd:deutan'),
            item('Protanopia (red-blind)', 'view.cvd:protan'),
            item('Tritanopia (blue-blind)', 'view.cvd:tritan'),
            item('Grayscale', 'view.cvd:gray'),
            item('Normal Colours', 'view.cvd:none'),
          ],
        },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Insert',
      submenu: [
        item('New Data Table and Graph…', 'insert.table', 'CmdOrCtrl+T'),
        item('Sample Data Gallery…', 'help.samples'),
        item('New Analysis…', 'analyze.new'),
        item('New Graph of Existing Data…', 'insert.graph'),
        item('New Layout…', 'insert.layout'),
        item('New Info Sheet', 'insert.info'),
        item('Duplicate Current Sheet', 'insert.duplicate'),
        item('Duplicate with Linked Sheets (with the data)', 'insert.family'),
        item('Duplicate with Linked Sheets, Empty Table for New Data', 'insert.familyEmpty'),
        item('Clone Graph (new empty table)', 'insert.cloneGraph'),
        { type: 'separator' },
        {
          label: 'Draw',
          submenu: [
            item('Line', 'draw.line'),
            item('Arrow', 'draw.arrow'),
            item('Double Arrow', 'draw.arrow2'),
            item('Line With End Caps', 'draw.caps'),
            item('Bracket', 'draw.bracketDown'),
            item('Line With Text', 'draw.t.line'),
            item('Bracket With Text', 'draw.t.bracketDown'),
            { type: 'separator' },
            item('Rectangle', 'draw.rect'),
            item('Rounded Rectangle', 'draw.roundRect'),
            item('Square', 'draw.square'),
            item('Ellipse', 'draw.ellipse'),
            item('Circle', 'draw.circle'),
            item('Arc', 'draw.arc'),
            item('Corner Line', 'draw.elbowHV'),
            item('Corner Arrow', 'draw.elbowArrowUp'),
          ],
        },
        item('Text', 'draw.text'),
        item('Text in a Box', 'draw.textBox'),
        item('Picture…', 'draw.picture'),
        item('Inset Graph…', 'draw.insetGraph'),
        item('Results of the Analysis (live)', 'write.results'),
        item('Results of the Analysis (fixed copy)', 'write.resultsFixed'),
        {
          label: 'Information',
          submenu: [item('Date', 'write.info:date'), item('Time', 'write.info:time'), item('Project Title', 'write.info:project'), item('File Name', 'write.info:file'), item('Graph Name', 'write.info:graph'), item('Data Table Name', 'write.info:table')],
        },
        { type: 'separator' },
        item('Pairwise Comparisons…', 'change.pairwise'),
        { type: 'separator' },
        item('Add Data Set Column', 'insert.dataset'),
        item('Insert Row Above', 'insert.rowAbove'),
        item('Delete Rows', 'insert.deleteRows'),
      ],
    },
    {
      label: 'Analyze',
      submenu: [
        item('Analyze Data…', 'analyze.new', 'CmdOrCtrl+R'),
        item('Change Analysis Parameters…', 'analyze.params'),
        item('Recalculate All Analyses', 'analyze.recalcAll', 'CmdOrCtrl+Shift+R'),
        item('Power and Sample Size…', 'analyze.power'),
        item('Which Test?…', 'analyze.whichTest'),
        {
          label: 'Lab Assistants',
          submenu: [
            item('ELISA (Standard Curve)…', 'analyze.elisa'),
            item('Western Blot (Band Ratios)…', 'analyze.assay:blot'),
            item('Protein Assay (Bradford or BCA)…', 'analyze.assay:protein'),
            item('Cell Viability (IC50)…', 'analyze.assay:viability'),
            item('Enzyme Kinetics…', 'analyze.assay:kinetics'),
            item('Time Course…', 'analyze.assay:timecourse'),
            item('Particle Counts (ImageJ)…', 'analyze.assay:particles'),
            item('Drug Combination (Synergy)…', 'analyze.assay:combo'),
            item('Colony Formation (Clonogenic)…', 'analyze.assay:clonogenic'),
            item('Wound Healing (Scratch)…', 'analyze.assay:scratch'),
            item('Pharmacokinetics (No Model)…', 'analyze.assay:pk'),
            item('Detection and Quantification Limits…', 'analyze.assay:lod'),
            item('Quality Control Chart…', 'analyze.assay:qc'),
            item('Release Profile Similarity (f2)…', 'analyze.assay:f2'),
          ],
        },
        {
          label: 'Quick Transform to a New Table',
          submenu: [
            item('Log10', 'table.quick:log10'),
            item('Natural Log (ln)', 'table.quick:ln'),
            item('Log2', 'table.quick:log2'),
            item('Square Root', 'table.quick:sqrt'),
            item('1/Y', 'table.quick:reciprocal'),
            { type: 'separator' },
            item('Z Scores (each column)', 'table.quick:zscore'),
            item('Ranks (each column)', 'table.quick:rank'),
            item('Normalize Each Column (0 to 100%)', 'table.quick:normalize'),
          ],
        },
        {
          label: 'Data Tools',
          submenu: [
            item('Check Data…', 'table.checks'),
            item('Add a Formula Column…', 'data.tool:formula'),
            item('Recode or Bin a Column…', 'data.tool:bin'),
            item('Dates and Durations…', 'data.dates'),
            item('Reshape: Wide and Long…', 'data.tool:reshape'),
            item('Merge Two Tables…', 'data.tool:merge'),
            item('Plate Reader Layout…', 'data.plate'),
            item('Paste with Preview…', 'data.pasteSpecial', 'CmdOrCtrl+Shift+V'),
            item('Cleaning Steps…', 'data.clean'),
            item('Record and Replay a Workflow…', 'data.workflow'),
            item('Colour Cells by Value…', 'data.tint'),
            item('Group and Summarise…', 'data.summarise'),
          ],
        },
        { type: 'separator' },
        item('Save Analysis Method of This Table…', 'method.save'),
        item('Apply a Saved Method to This Table…', 'method.apply'),
      ],
    },
    {
      label: 'Graph',
      submenu: [
        item('Graph Type…', 'change.graphType'),
        item('Format Graph…', 'change.formatGraph'),
        item('Format Axes…', 'change.formatAxes'),
        item('Format Data Table…', 'table.format'),
        { type: 'separator' },
        {
          label: 'Pairwise Comparisons',
          submenu: [
            item('Automatically Add Pairwise Comparisons', 'change.pairwiseAuto'),
            item('Pairwise Comparison Brackets…', 'change.pairwise'),
            item('Choose Pairwise Comparisons to Plot…', 'change.pairwiseChoose'),
            item('Remove Pairwise Comparisons', 'change.pairwiseRemove'),
          ],
        },
        {
          label: 'Color Scheme',
          submenu: [
            ...SCHEME_MENU.map(([id, label]) => (id ? item(label, `change.scheme:${id}`) : { type: 'separator' })),
            { type: 'separator' },
            item('Browse Color Schemes…', 'change.colorScheme'),
            item('Define Color Scheme…', 'change.defineScheme'),
          ],
        },
        { type: 'separator' },
        item('Frame and Origin…', 'change.frame'),
        item('X Axis…', 'change.xAxis'),
        item('Left Y Axis…', 'change.yAxis'),
        item('Right Y Axis…', 'change.y2Axis'),
        item('Axes Titles and Fonts…', 'change.titles'),
        { type: 'separator' },
        item('Data Set Order and Arrangement…', 'change.dataSetOrder'),
        item('Reverse Data Set Order', 'change.reverseOrder'),
        {
          label: 'Resize Graph',
          submenu: [item('Smaller', 'change.smaller'), item('Larger', 'change.larger'), item('More Choices…', 'change.frame')],
        },
        { type: 'separator' },
        item('Figure Caption…', 'graph.caption'),
        item('Saved Annotations…', 'graph.annotations'),
        item('Small Multiples…', 'graph.smallMultiples'),
        item('Only These Rows…', 'data.rowFilter'),
        item('The Look of This Graph…', 'change.look'),
        item('Match Graphs to This One…', 'change.magic'),
        item('Graph Styles…', 'change.styles'),
        item('Graph Templates…', 'change.templates'),
        { type: 'separator' },
        item('Analysis Parameters…', 'analyze.params'),
      ],
    },
    {
      label: 'Objects',
      submenu: [
        item('Select an Area', 'draw.lasso'),
        { type: 'separator' },
        item('Bring to Front', 'arrange.front', 'CmdOrCtrl+Shift+]'),
        item('Bring Forward', 'arrange.forward', 'CmdOrCtrl+]'),
        item('Send Backward', 'arrange.backward', 'CmdOrCtrl+['),
        item('Send to Back', 'arrange.back', 'CmdOrCtrl+Shift+['),
        { type: 'separator' },
        {
          label: 'Align',
          submenu: [
            item('Align Left', 'arrange.align:left'),
            item('Center Horizontally', 'arrange.align:center'),
            item('Align Right', 'arrange.align:right'),
            { type: 'separator' },
            item('Align Top', 'arrange.align:top'),
            item('Center Vertically', 'arrange.align:middle'),
            item('Align Bottom', 'arrange.align:bottom'),
          ],
        },
        {
          label: 'Distribute',
          submenu: [item('Distribute Horizontally', 'arrange.distribute:h'), item('Distribute Vertically', 'arrange.distribute:v')],
        },
        item('Group', 'arrange.group', 'CmdOrCtrl+G'),
        item('Ungroup', 'arrange.ungroup', 'CmdOrCtrl+Shift+G'),
        item('Snap to Grid', 'arrange.snap'),
        { type: 'separator' },
        item('Duplicate Object', 'arrange.duplicate', 'CmdOrCtrl+D'),
        item('Lock / Unlock Object', 'arrange.lock'),
        { type: 'separator' },
        item('Format Object…', 'draw.format'),
        item('Delete Object', 'draw.delete'),
      ],
    },
    {
      label: 'Linked',
      submenu: [
        item('Go to Data Table', 'family.table'),
        item('Go to Results', 'family.results'),
        item('Go to Graph', 'family.graph'),
        { type: 'separator' },
        item('Analyze This Data Table…', 'family.analyze'),
        item('New Graph of This Data Table', 'family.newGraph'),
        item('Duplicate Data Table', 'family.duplicate'),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('GraphStat Help', 'help.pages', 'F1'),
        item('Learn GraphStat', 'help.learn'),
        item('Sample Data Gallery…', 'help.samples'),
        item('Keyboard Shortcuts', 'help.shortcuts'),
        { type: 'separator' },
        item('Download the Latest Version', 'help.releases'),
        item('Report a Problem or Ask for a Feature', 'help.issues'),
        item('GraphStat on GitHub', 'help.repo'),
        { type: 'separator' },
        item(`About GraphStat ${app.getVersion()}`, 'help.about'),
      ],
    },
  ];
  menuCommands = [...seen.values()];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC ----------
const FILTERS = [{ name: 'GraphStat project', extensions: ['gstat'] }];
// Open… is for GraphStat projects only. Data from other programs comes in with Import Data.
const OPEN_FILTERS = [{ name: 'GraphStat project', extensions: ['gstat'] }];
const OPENABLE = /\.gstat$/i;

ipcMain.handle('file:open-dialog', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { filters: OPEN_FILTERS, properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('import:pick', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: 'Import data',
    filters: [
      { name: 'Data files', extensions: ['csv', 'tsv', 'txt', 'tab', 'xlsx', 'xlsm', 'xls', 'ods', 'json', 'sav', 'zsav', 'dta', 'xpt', 'sas7bdat', 'prism', 'pzfx'] },
      { name: 'SPSS, Stata and SAS', extensions: ['sav', 'zsav', 'dta', 'xpt', 'sas7bdat'] },
      { name: 'All files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  const stat = await fs.stat(p);
  if (stat.size > 300 * 1024 * 1024) throw new Error('This file is larger than 300 MB.');
  return { name: path.basename(p), path: p, bytes: new Uint8Array(await fs.readFile(p)) };
});

// Import Folder (0.25): every data file in one folder, each to be made into its own table.
const FOLDER_EXT = new Set(['.csv', '.tsv', '.txt', '.tab', '.xlsx', '.xlsm', '.ods']);
ipcMain.handle('import:pick-folder', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { title: 'Import every data file in a folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const folder = r.filePaths[0];
  const names = (await fs.readdir(folder)).filter((n) => !n.startsWith('.') && !n.startsWith('~$') && FOLDER_EXT.has(path.extname(n).toLowerCase())).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const files = [];
  let total = 0;
  for (const n of names.slice(0, 200)) {
    const p = path.join(folder, n);
    const st = await fs.stat(p);
    if (!st.isFile()) continue;
    total += st.size;
    if (total > 300 * 1024 * 1024) throw new Error('The files in this folder add up to more than 300 MB.');
    files.push({ name: n, path: p, bytes: new Uint8Array(await fs.readFile(p)) });
  }
  return { folder: path.basename(folder), files, more: Math.max(0, names.length - 200) };
});

// ----- Large text files (0.29): read in chunks, so a file of millions of rows never lands in memory whole -----
const readline = require('node:readline');
const fsStream = require('node:fs');

/** Splits one line of a delimited file, honouring quotes. */
function splitLine(line, d) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === d) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

function guessDelimiter(lines) {
  const counts = { ',': 0, '\t': 0, ';': 0, '|': 0 };
  for (const d of Object.keys(counts)) {
    const widths = new Map();
    lines.forEach((l) => {
      const w = splitLine(l, d).length;
      if (w > 1) widths.set(w, (widths.get(w) ?? 0) + 1);
    });
    counts[d] = Math.max(0, ...widths.values());
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

/** Reads a file line by line and hands each line to `onLine`; stops when it returns false. */
async function eachLine(file, onLine) {
  const rl = readline.createInterface({ input: fsStream.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let i = 0;
  for await (const line of rl) {
    if (onLine(line, i) === false) break;
    i += 1;
  }
  rl.close();
}

const BIG_EXT = ['csv', 'tsv', 'txt', 'tab', 'dat'];

ipcMain.handle('big:pick', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: 'Open a large text file',
    filters: [{ name: 'Text and CSV files', extensions: BIG_EXT }, { name: 'All files', extensions: ['*'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  const st = await fs.stat(file);
  const head = [];
  await eachLine(file, (line, i) => {
    head.push(line);
    return i < 40;
  });
  const delimiter = guessDelimiter(head.slice(0, 20).filter(Boolean));
  return { name: path.basename(file), path: file, size: st.size, head, delimiter };
});

/** Counts the rows of a file without keeping any of it. */
ipcMain.handle('big:count', async (_e, file) => {
  let n = 0;
  await eachLine(file, () => {
    n += 1;
  });
  return n;
});

/**
 * Reads the rows that are wanted: the first ones, every Nth, a random one in K, or the rows whose
 * chosen column passes a test. Only the kept rows are ever held, so the file's size does not matter.
 */
ipcMain.handle('big:read', async (_e, o) => {
  const d = o.delimiter === '\\t' ? '\t' : o.delimiter || ',';
  const header = o.header !== false;
  const max = Math.max(1, Math.min(o.maxRows ?? 100000, 500000));
  const step = Math.max(1, Math.round(o.step ?? 1));
  const chance = Math.max(0, Math.min(1, o.chance ?? 1));
  const skip = Math.max(0, Math.round(o.skip ?? 0));
  const test = o.test ?? 'none';
  const col = Math.max(0, Math.round(o.column ?? 0));
  const v1 = o.value ?? '';
  const num1 = Number(v1);
  const num2 = Number(o.value2 ?? '');
  let head = null;
  const rows = [];
  let seen = 0;
  let kept = 0;
  let matched = 0;
  // A plain repeatable generator, so the same sample comes back a second time.
  let seed = (o.seed ?? 1) >>> 0 || 1;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const passes = (cells) => {
    if (test === 'none') return true;
    const cell = (cells[col] ?? '').trim();
    const n = Number(cell);
    switch (test) {
      case 'contains':
        return cell.toLowerCase().includes(String(v1).toLowerCase());
      case 'equals':
        return cell.toLowerCase() === String(v1).toLowerCase();
      case 'notEmpty':
        return cell !== '';
      case 'gt':
        return Number.isFinite(n) && n > num1;
      case 'lt':
        return Number.isFinite(n) && n < num1;
      case 'between':
        return Number.isFinite(n) && n >= Math.min(num1, num2) && n <= Math.max(num1, num2);
      default:
        return true;
    }
  };
  await eachLine(o.path, (line, i) => {
    if (line === '') return true;
    const cells = splitLine(line, d);
    if (header && i === 0) {
      head = cells;
      return true;
    }
    seen += 1;
    if (!passes(cells)) return true;
    matched += 1;
    if (matched <= skip) return true;
    if ((matched - skip - 1) % step !== 0) return true;
    if (chance < 1 && rnd() > chance) return true;
    rows.push(cells);
    kept += 1;
    return kept < max;
  });
  const width = Math.max(head ? head.length : 0, ...rows.map((r) => r.length), 1);
  const pad = (r) => (r.length === width ? r : [...r, ...Array(width - r.length).fill('')]);
  return { grid: [...(head ? [pad(head)] : []), ...rows.map(pad)], rowsRead: seen, matched, kept, truncated: kept >= max };
});

// ----- Linked data files (0.15): tables that re-import when their file changes -----
const LINK_EXT = new Set(['.csv', '.tsv', '.txt', '.tab', '.xlsx', '.xlsm', '.xls', '.ods', '.json']);
const linkWatchers = new Map(); // path -> { senders: Set<WebContents> }
const fsSync = require('node:fs');
ipcMain.handle('link:read', async (_e, p) => {
  if (typeof p !== 'string' || !LINK_EXT.has(path.extname(p).toLowerCase())) throw new Error('Only data files (CSV, text or Excel) can be linked.');
  const stat = await fs.stat(p);
  if (stat.size > 100 * 1024 * 1024) throw new Error('This file is larger than 100 MB.');
  return { name: path.basename(p), bytes: new Uint8Array(await fs.readFile(p)), mtime: stat.mtimeMs };
});
ipcMain.handle('link:watch', (e, paths) => {
  const want = new Set((Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string' && LINK_EXT.has(path.extname(p).toLowerCase())));
  for (const [p, w] of linkWatchers) {
    w.senders.delete(e.sender);
    if (!want.has(p) && w.senders.size === 0) {
      fsSync.unwatchFile(p);
      linkWatchers.delete(p);
    }
  }
  for (const p of want) {
    let w = linkWatchers.get(p);
    if (!w) {
      w = { senders: new Set() };
      linkWatchers.set(p, w);
      fsSync.watchFile(p, { interval: 1500 }, (cur, prev) => {
        if (cur.mtimeMs === prev.mtimeMs && cur.size === prev.size) return;
        for (const s of w.senders) if (!s.isDestroyed()) s.send('link:changed', p);
      });
    }
    w.senders.add(e.sender);
  }
  return true;
});

ipcMain.handle('shortcuts:list', async () => menuCommands);
ipcMain.handle('shortcuts:set', async (_e, map) => {
  const clean = {};
  for (const [k, v] of Object.entries(map || {})) if (typeof k === 'string' && typeof v === 'string' && v.length < 40) clean[k] = v;
  await fs.writeFile(shortcutsFile(), JSON.stringify(clean, null, 1));
  await buildMenu();
  return menuCommands;
});

// Recent projects that still exist, newest first, for the welcome screen.
ipcMain.handle('recent:list', async () => {
  const out = [];
  for (const p of await readRecent()) {
    try {
      const st = await fs.stat(p);
      if (st.isFile()) out.push({ path: p, name: path.basename(p), folder: path.dirname(p), mtime: st.mtimeMs });
    } catch {
      /* moved or deleted */
    }
  }
  return out;
});

ipcMain.handle('file:read', async (_e, p) => {
  const buf = await fs.readFile(p);
  if (/\.gstat$/i.test(p)) await addRecent(p);
  return new Uint8Array(buf);
});

ipcMain.handle('file:save-dialog', async (e, defaultName) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { filters: FILTERS, defaultPath: defaultName });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle('file:write', async (_e, p, bytes) => {
  const tmp = p + '.tmp';
  await fs.writeFile(tmp, Buffer.from(bytes));
  await fs.rename(tmp, p);
  await addRecent(p);
  return true;
});

ipcMain.handle('autosave:write', async (_e, id, bytes) => {
  await fs.mkdir(autosaveDir(), { recursive: true });
  const safe = String(id).replace(/[^\w-]/g, '');
  await fs.writeFile(path.join(autosaveDir(), safe + '.gstat'), Buffer.from(bytes));
});

ipcMain.handle('autosave:clear', async (_e, id) => {
  const safe = String(id).replace(/[^\w-]/g, '');
  await fs.rm(path.join(autosaveDir(), safe + '.gstat'), { force: true });
});

ipcMain.handle('autosave:list', async () => {
  try {
    const names = await fs.readdir(autosaveDir());
    const out = [];
    for (const n of names.filter((x) => x.endsWith('.gstat'))) {
      const p = path.join(autosaveDir(), n);
      const st = await fs.stat(p);
      out.push({ id: n.replace(/\.gstat$/, ''), mtime: st.mtimeMs });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
});

ipcMain.handle('autosave:read', async (_e, id) => {
  const safe = String(id).replace(/[^\w-]/g, '');
  return new Uint8Array(await fs.readFile(path.join(autosaveDir(), safe + '.gstat')));
});

// ---------- templates and saved analysis methods (0.13), kept in the settings folder ----------
const libraryDir = (kind) => path.join(app.getPath('userData'), kind === 'method' ? 'methods' : 'templates');
const libraryExt = (kind) => (kind === 'method' ? '.json' : '.gstat');
const libraryName = (name) => String(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'Untitled';

ipcMain.handle('library:list', async (_e, kind) => {
  try {
    const dir = libraryDir(kind);
    const names = (await fs.readdir(dir)).filter((n) => n.endsWith(libraryExt(kind)));
    const out = [];
    for (const n of names) {
      const st = await fs.stat(path.join(dir, n));
      out.push({ name: n.slice(0, -libraryExt(kind).length), mtime: st.mtimeMs });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
});

ipcMain.handle('library:write', async (_e, kind, name, bytes) => {
  await fs.mkdir(libraryDir(kind), { recursive: true });
  const n = libraryName(name);
  await fs.writeFile(path.join(libraryDir(kind), n + libraryExt(kind)), Buffer.from(bytes));
  return n;
});

ipcMain.handle('library:read', async (_e, kind, name) => new Uint8Array(await fs.readFile(path.join(libraryDir(kind), libraryName(name) + libraryExt(kind)))));

ipcMain.handle('library:delete', async (_e, kind, name) => {
  await fs.rm(path.join(libraryDir(kind), libraryName(name) + libraryExt(kind)), { force: true });
  return true;
});

ipcMain.handle('export:save', async (e, { defaultName, ext, bytes }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const names = { xlsx: 'Excel workbook', png: 'PNG image', tif: 'TIFF image', jpg: 'JPEG image', bmp: 'BMP image', svg: 'SVG vector image', pdf: 'PDF document', html: 'Web page', zip: 'ZIP archive', csv: 'CSV file', docx: 'Word document' };
  const r = await dialog.showSaveDialog(win, {
    defaultPath: defaultName,
    filters: [{ name: names[ext] || ext, extensions: [ext] }],
  });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(bytes));
  return r.filePath;
});

ipcMain.handle('export:pdf', async (_e, { svg, widthPt, heightPt }) => {
  // Render the SVG in a hidden window and print it to a PDF page of exactly that size.
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  const html = `<!DOCTYPE html><html><head><style>@page{size:${widthPt}pt ${heightPt}pt;margin:0}html,body{margin:0;padding:0}svg{display:block;width:${widthPt}pt;height:${heightPt}pt}</style></head><body>${svg}</body></html>`;
  await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await pdfWin.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  pdfWin.destroy();
  return new Uint8Array(pdf);
});

// A whole-project report (0.19): an HTML page printed to PDF on A4 or Letter pages.
ipcMain.handle('report:pdf', async (_e, { html, pageSize }) => {
  // A report can pass Chromium's 2 MB limit on data: URLs, so it is loaded from a temporary file.
  const tmp = path.join(app.getPath('temp'), `graphstat-report-${process.pid}-${Date.now()}.html`);
  await fs.writeFile(tmp, html, 'utf8');
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await pdfWin.loadFile(tmp);
    const pdf = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: pageSize === 'Letter' ? 'Letter' : 'A4', margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } });
    return new Uint8Array(pdf);
  } finally {
    pdfWin.destroy();
    fs.unlink(tmp).catch(() => {});
  }
});

// Several graphs, one page each, in one PDF.
ipcMain.handle('export:pdf-pages', async (_e, { pages }) => {
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  const css = pages.map((p, i) => `@page p${i}{size:${p.widthPt}pt ${p.heightPt}pt;margin:0}.p${i}{page:p${i};width:${p.widthPt}pt;height:${p.heightPt}pt}`).join('');
  const body = pages.map((p, i) => `<div class="pg p${i}">${p.svg}</div>`).join('');
  const html = `<!DOCTYPE html><html><head><style>${css}html,body{margin:0;padding:0}.pg{break-after:page;overflow:hidden}.pg svg{display:block;width:100%;height:100%}</style></head><body>${body}</body></html>`;
  await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await pdfWin.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  pdfWin.destroy();
  return new Uint8Array(pdf);
});

// Export each graph to its own file in a folder the user picks.
ipcMain.handle('export:pick-folder', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('export:write-in-folder', async (_e, { folder, name, bytes }) => {
  const safe = String(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || 'graph';
  const target = path.join(folder, safe);
  await fs.writeFile(target, Buffer.from(bytes));
  return target;
});

// Copy a graph to the clipboard. On Windows it goes on in several formats at once (PNG, bitmap
// and SVG), so PowerPoint and Word offer paste options; Electron's own clipboard can hold only one
// picture format, so a short PowerShell script does it. Elsewhere, or if that fails, a picture.
const CLIP_PS = `
param([string]$png, [string]$svg)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$pngBytes = [IO.File]::ReadAllBytes($png)
$d = New-Object System.Windows.Forms.DataObject
$d.SetData('PNG', $false, (New-Object IO.MemoryStream(,$pngBytes)))
if ($svg -ne '') {
  $svgBytes = [IO.File]::ReadAllBytes($svg)
  $d.SetData('image/svg+xml', $false, (New-Object IO.MemoryStream(,$svgBytes)))
}
$img = [System.Drawing.Image]::FromStream((New-Object IO.MemoryStream(,$pngBytes)))
$d.SetImage($img)
[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)
`;
ipcMain.handle('clipboard:image', async (_e, { png, svg }) => {
  const image = nativeImage.createFromBuffer(Buffer.from(png));
  if (process.platform === 'win32') {
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'graphstat-clip-'));
    try {
      const script = path.join(dir, 'clip.ps1');
      const pngPath = path.join(dir, 'graph.png');
      const svgPath = svg ? path.join(dir, 'graph.svg') : '';
      await fs.writeFile(script, CLIP_PS, 'utf8');
      await fs.writeFile(pngPath, Buffer.from(png));
      if (svg) await fs.writeFile(svgPath, Buffer.from(svg));
      await new Promise((resolve, reject) =>
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, pngPath, svgPath], { windowsHide: true, timeout: 20000 }, (err) => (err ? reject(err) : resolve())),
      );
      return svg ? 'picture and vector' : 'picture';
    } catch (err) {
      console.error('Clipboard script failed, copying a picture only:', err);
      clipboard.writeImage(image);
      return 'picture';
    } finally {
      fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
  clipboard.writeImage(image);
  return 'picture';
});

// Cut, copy and paste from the toolbar act on whatever has the focus in the page.
ipcMain.handle('edit:command', (e, cmd) => {
  const wc = e.sender;
  if (cmd === 'cut') wc.cut();
  else if (cmd === 'copy') wc.copy();
  else if (cmd === 'paste') wc.paste();
});

// Print graphs: one page each, with the system print dialog.
ipcMain.handle('print:svgs', async (_e, { pages }) => {
  const printWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  // Each page is portrait or landscape as set for its graph (File > Page Orientation).
  const body = pages.map((p) => `<div class="pg${p.landscape ? ' land' : ''}">${p.svg}</div>`).join('');
  const html = `<!DOCTYPE html><html><head><style>@page land{size:landscape}html,body{margin:0}.pg{break-after:page;display:flex;justify-content:center;padding-top:0.5in}.pg svg{max-width:7.5in;height:auto}.pg.land{page:land}.pg.land svg{max-width:10in;max-height:7in}</style></head><body>${body}</body></html>`;
  await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  return await new Promise((resolve) => {
    printWin.webContents.print({ silent: false, printBackground: true, landscape: pages.length > 0 && pages.every((p) => p.landscape) }, (ok, reason) => {
      printWin.destroy();
      resolve(ok ? 'printed' : reason || 'cancelled');
    });
  });
});

// Pick a picture to place on a graph.
ipcMain.handle('image:pick', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'tif', 'tiff'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  return { name: path.basename(p), bytes: new Uint8Array(await fs.readFile(p)) };
});

// Help links open in the browser. Only these addresses are allowed.
const HELP_LINKS = {
  releases: 'https://github.com/azukabi/GraphStat/releases',
  issues: 'https://github.com/azukabi/GraphStat/issues',
  repo: 'https://github.com/azukabi/GraphStat',
};
ipcMain.handle('app:open-link', async (_e, key) => {
  const url = HELP_LINKS[key];
  if (url) await shell.openExternal(url);
  return !!url;
});

ipcMain.handle('app:confirm-close', async (e, { dirty, title }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!dirty) return 'discard';
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    message: `Save changes to "${title}" before closing?`,
    detail: 'Your changes will be lost if you don’t save them.',
  });
  return ['save', 'discard', 'cancel'][r.response];
});

ipcMain.on('app:close-now', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win) {
    win.forceClose = true;
    win.close();
  }
});

ipcMain.on('app:set-title', (e, title) => {
  BrowserWindow.fromWebContents(e.sender)?.setTitle(title);
});

ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));

// ---------- command line export (0.22) ----------
// "GraphStat" --export project.gstat --out folder [--format csv,png,svg,pdf] [--dpi 300]
function cliArgs(argv) {
  const i = argv.indexOf('--export');
  if (i < 0) return null;
  const get = (flag, d) => {
    const k = argv.indexOf(flag);
    return k >= 0 && argv[k + 1] && !argv[k + 1].startsWith('--') ? argv[k + 1] : d;
  };
  const file = argv[i + 1];
  const out = get('--out', file ? path.join(path.dirname(file), path.basename(file, path.extname(file)) + ' export') : '');
  const formats = String(get('--format', 'csv,png'))
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => ['csv', 'png', 'svg', 'pdf', 'tif', 'jpg'].includes(s));
  return { file: file ? path.resolve(file) : '', out: out ? path.resolve(out) : '', formats: formats.length ? formats : ['csv'], dpi: Number(get('--dpi', '300')) || 300 };
}

const cli = cliArgs(process.argv);

function runCli() {
  const log = (s) => process.stdout.write(s + '\n');
  if (!cli.file || !OPENABLE.test(cli.file)) {
    log('Usage: graphstat --export project.gstat [--out folder] [--format csv,png,svg,pdf,tif,jpg] [--dpi 300]');
    app.exit(2);
    return;
  }
  const written = [];
  ipcMain.handle('cli:write', async (_e, name, bytes) => {
    const safe = String(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 180);
    await fs.mkdir(cli.out, { recursive: true });
    const p = path.join(cli.out, safe);
    await fs.writeFile(p, Buffer.from(bytes));
    written.push(p);
    log(`wrote ${p}`);
    return p;
  });
  ipcMain.on('cli:done', (_e, msg) => {
    if (msg) log(msg);
    log(`${written.length} file${written.length === 1 ? '' : 's'} written.`);
    app.exit(msg && msg.startsWith('Error') ? 1 : 0);
  });
  const win = new BrowserWindow({
    show: false,
    width: 1400,
    height: 900,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(`${SCHEME}://${HOST}/index.html`);
  win.webContents.once('did-finish-load', () => win.webContents.send('cli:export', { file: cli.file, formats: cli.formats, dpi: cli.dpi }));
  setTimeout(() => {
    log('Error: timed out after 5 minutes.');
    app.exit(1);
  }, 300000);
}

// ---------- app ----------
const gotLock = cli ? true : app.requestSingleInstanceLock();
if (cli) {
  app.whenReady().then(() => {
    serveApp();
    runCli();
  });
} else if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const file = argv.find((a) => OPENABLE.test(a));
    createWindow(file);
  });

  app.on('open-file', (e, p) => {
    e.preventDefault();
    if (app.isReady()) createWindow(p);
    else pendingOpen.push(p);
  });

  app.whenReady().then(async () => {
    serveApp();
    await buildMenu();
    const fromArgs = process.argv.slice(1).find((a) => OPENABLE.test(a));
    const first = pendingOpen.shift() || fromArgs;
    createWindow(first);
    for (const p of pendingOpen) createWindow(p);
    pendingOpen = [];
    app.on('activate', () => {
      if (windows.size === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
