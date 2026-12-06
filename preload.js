// ZAHU DJ — puente seguro entre la interfaz y el sistema
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('zahu', {
  platform: process.platform,
  pickFolders: () => ipcRenderer.invoke('pick-folders'),
  pickFiles: (lrc) => ipcRenderer.invoke('pick-files', !!lrc),
  scanFolder: (p) => ipcRenderer.invoke('scan-folder', p),
  stat: (p) => ipcRenderer.invoke('stat', p),
  readText: (p) => ipcRenderer.invoke('read-text', p),
  writeText: (p, s) => ipcRenderer.invoke('write-text', p, s),
  writeFile: (p, buf) => ipcRenderer.invoke('write-file', p, buf),
  saveDialog: (name, filters) => ipcRenderer.invoke('save-dialog', name, filters),
  showItem: (p) => ipcRenderer.invoke('show-item', p),
  aiCheck: (py) => ipcRenderer.invoke('ai-check', py),
  aiSeparate: (file, py, job, opts) => ipcRenderer.invoke('ai-separate', file, py, job, opts),
  aiLyrics: (file, opts, job) => ipcRenderer.invoke('ai-lyrics', file, opts, job),
  aiInstall: (py, job) => ipcRenderer.invoke('ai-install', py, job),
  aiCancel: (job) => ipcRenderer.invoke('ai-cancel', job),
  appVersion: () => ipcRenderer.invoke('app-version'),
  checkUpdates: () => ipcRenderer.invoke('update-check'),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, d) => cb(d)),
  onAiProgress: (cb) => ipcRenderer.on('ai-progress', (_e, d) => cb(d)),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } }
});
