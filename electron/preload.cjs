const { contextBridge, ipcRenderer } = require('electron')

/** 画面から呼べる操作。型は src/app/desktop.ts */
contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (text) => ipcRenderer.invoke('data:save', text),
  savePdf: (name) => ipcRenderer.invoke('pdf:save', name),
  listBackups: () => ipcRenderer.invoke('backup:list'),
  createBackup: () => ipcRenderer.invoke('backup:create'),
  restoreBackup: (name) => ipcRenderer.invoke('backup:restore', name),
  updateInfo: () => ipcRenderer.invoke('update:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  setAutoUpdate: (on) => ipcRenderer.invoke('update:auto', on),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (f) => { ipcRenderer.on('update:state', (_, state) => f(state)) },
})
