// The only bridge between the page and the computer. Exposes a small, fixed API.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gs', {
  openDialog: () => ipcRenderer.invoke('file:open-dialog'),
  readFile: (p) => ipcRenderer.invoke('file:read', p),
  recentList: () => ipcRenderer.invoke('recent:list'),
  shortcutsList: () => ipcRenderer.invoke('shortcuts:list'),
  shortcutsSet: (map) => ipcRenderer.invoke('shortcuts:set', map),
  importPick: () => ipcRenderer.invoke('import:pick'),
  importPickFolder: () => ipcRenderer.invoke('import:pick-folder'),
  bigPick: () => ipcRenderer.invoke('big:pick'),
  bigCount: (p) => ipcRenderer.invoke('big:count', p),
  bigRead: (o) => ipcRenderer.invoke('big:read', o),
  saveDialog: (name) => ipcRenderer.invoke('file:save-dialog', name),
  writeFile: (p, bytes) => ipcRenderer.invoke('file:write', p, bytes),
  autosaveWrite: (id, bytes) => ipcRenderer.invoke('autosave:write', id, bytes),
  autosaveClear: (id) => ipcRenderer.invoke('autosave:clear', id),
  autosaveList: () => ipcRenderer.invoke('autosave:list'),
  autosaveRead: (id) => ipcRenderer.invoke('autosave:read', id),
  libraryList: (kind) => ipcRenderer.invoke('library:list', kind),
  libraryWrite: (kind, name, bytes) => ipcRenderer.invoke('library:write', kind, name, bytes),
  libraryRead: (kind, name) => ipcRenderer.invoke('library:read', kind, name),
  libraryDelete: (kind, name) => ipcRenderer.invoke('library:delete', kind, name),
  exportSave: (opts) => ipcRenderer.invoke('export:save', opts),
  exportPdf: (opts) => ipcRenderer.invoke('export:pdf', opts),
  reportPdf: (opts) => ipcRenderer.invoke('report:pdf', opts),
  exportPdfPages: (opts) => ipcRenderer.invoke('export:pdf-pages', opts),
  exportPickFolder: () => ipcRenderer.invoke('export:pick-folder'),
  exportWriteInFolder: (opts) => ipcRenderer.invoke('export:write-in-folder', opts),
  copyImage: (opts) => ipcRenderer.invoke('clipboard:image', opts),
  editCommand: (cmd) => ipcRenderer.invoke('edit:command', cmd),
  printSvgs: (opts) => ipcRenderer.invoke('print:svgs', opts),
  pickImage: () => ipcRenderer.invoke('image:pick'),
  openLink: (key) => ipcRenderer.invoke('app:open-link', key),
  confirmClose: (opts) => ipcRenderer.invoke('app:confirm-close', opts),
  closeNow: () => ipcRenderer.send('app:close-now'),
  setTitle: (t) => ipcRenderer.send('app:set-title', t),
  info: () => ipcRenderer.invoke('app:info'),
  linkRead: (p) => ipcRenderer.invoke('link:read', p),
  linkWatch: (paths) => ipcRenderer.invoke('link:watch', paths),
  onLinkChanged: (fn) => {
    const h = (_e, p) => fn(p);
    ipcRenderer.on('link:changed', h);
    return () => ipcRenderer.removeListener('link:changed', h);
  },
  onMenu: (fn) => {
    const h = (_e, cmd) => fn(cmd);
    ipcRenderer.on('menu:command', h);
    return () => ipcRenderer.removeListener('menu:command', h);
  },
  onOpenPath: (fn) => {
    const h = (_e, p) => fn(p);
    ipcRenderer.on('file:open-path', h);
    return () => ipcRenderer.removeListener('file:open-path', h);
  },
  cliWrite: (name, bytes) => ipcRenderer.invoke('cli:write', name, bytes),
  cliDone: (msg) => ipcRenderer.send('cli:done', msg),
  onCliExport: (fn) => {
    const h = (_e, job) => fn(job);
    ipcRenderer.on('cli:export', h);
    return () => ipcRenderer.removeListener('cli:export', h);
  },
  onRequestClose: (fn) => {
    const h = () => fn();
    ipcRenderer.on('app:request-close', h);
    return () => ipcRenderer.removeListener('app:request-close', h);
  },
});
