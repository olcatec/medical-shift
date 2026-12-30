const { contextBridge, ipcRenderer } = require('electron')

// 閉じる前に、画面で進行中の保存が終わるのを待つ
let beforeClose = async () => {}
ipcRenderer.on('app:closing', () => beforeClose().finally(() => ipcRenderer.send('app:saved')))

let runTool = async () => { throw new Error('アプリの準備ができていません。少し待ってから、もう一度試してください') }
ipcRenderer.on('mcp:call', (_, id, name, args) => runTool(name, args)
  .then((text) => ({ text }), (e) => ({ error: e instanceof Error ? e.message : String(e) }))
  .then((reply) => ipcRenderer.send('mcp:reply', id, reply)))

/** 画面から呼べる操作。型は src/app/desktop.ts */
contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (text) => ipcRenderer.invoke('data:save', text),
  onClosing: (f) => { beforeClose = f },
  savePdf: (name) => ipcRenderer.invoke('pdf:save', name),
  listBackups: () => ipcRenderer.invoke('backup:list'),
  createBackup: () => ipcRenderer.invoke('backup:create'),
  restoreBackup: (name) => ipcRenderer.invoke('backup:restore', name),
  updateInfo: () => ipcRenderer.invoke('update:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  setAutoUpdate: (on) => ipcRenderer.invoke('update:auto', on),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  mcpInfo: () => ipcRenderer.invoke('mcp:info'),
  setMcp: (on) => ipcRenderer.invoke('mcp:set', on),
  saveMcpBundle: () => ipcRenderer.invoke('mcp:bundle'),
  onTool: (f) => { runTool = f },
  onUpdateState: (f) => { ipcRenderer.on('update:state', (_, state) => f(state)) },
})
