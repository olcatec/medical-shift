import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { listen } from './bridge.js'
import { bundle } from './mcpb.js'
import { openStorage } from './storage.js'
import { createUpdater } from './updater.js'

// file:// ではモジュールWorkerとWasmを読めないため、専用の app:// で配信する
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

const base = path.join(import.meta.dirname, '..')
const root = path.join(base, 'dist')
const userData = app.getPath('userData')
const storage = openStorage(userData)

ipcMain.handle('data:load', () => storage.load())
ipcMain.handle('data:save', (_, text) => storage.save(text))
ipcMain.handle('backup:list', () => storage.list())
ipcMain.handle('backup:create', () => storage.backup('import'))
ipcMain.handle('backup:restore', (_, name) => storage.restore(String(name)))

ipcMain.handle('pdf:save', async (event, name) => {
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    defaultPath: `${String(name).replace(/[\\/:*?"<>|]/g, '_')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (canceled) return
  await writeFile(filePath, await event.sender.printToPDF({ landscape: true, pageSize: 'A4', printBackground: true }))
})

// 更新。確認するかどうかはPCごとの設定で、シフトのデータとは別に持つ
const preferences = path.join(userData, 'preferences.json')
let autoUpdate = true, allowMcp = false
const savePreferences = () => writeFile(preferences, JSON.stringify({ autoUpdate, allowMcp }))
/** 更新元と公開鍵は、ビルド時に package.json へ書き込む（scripts/package.ts） */
const { update = {} } = JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8'))
const updater = createUpdater({
  ...(app.isPackaged ? update : {}), current: app.getVersion(), dir: path.join(userData, 'updates'), fetch: (url, init) => net.fetch(url, init),
  onState: (state) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:state', state) },
})
const updateInfo = () => ({ current: app.getVersion(), auto: autoUpdate, state: updater.state() })
ipcMain.handle('update:info', updateInfo)
ipcMain.handle('update:check', async () => { await updater.check(); return updateInfo() })
ipcMain.handle('update:auto', async (_, on) => {
  autoUpdate = on === true
  await savePreferences()
  if (autoUpdate) void updater.check()
  return updateInfo()
})
ipcMain.handle('update:install', async () => {
  const file = await updater.installer()
  await storage.backup('update') // 進行中の保存が終わるのも待つ
  await new Promise((resolve, reject) => {
    const child = spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' })
    child.once('error', () => reject(new Error('更新を始められませんでした')))
    child.once('spawn', () => { child.unref(); resolve() })
  })
  app.quit()
})

// AIとの接続。許可した場合だけ、別のプロセス（--mcp）からの頼みを受け、画面側の処理に渡す
const TOOL_TIMEOUT = 150_000
const callTool = (name, args) => new Promise((resolve, reject) => {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) return reject(new Error('アプリの画面が開いていません'))
  const id = randomUUID()
  const finish = (f) => { clearTimeout(timer); ipcMain.off('mcp:reply', onReply); f() }
  const onReply = (_, to, reply) => {
    if (to === id) finish(() => (reply.error === undefined ? resolve(reply.text) : reject(new Error(reply.error))))
  }
  const timer = setTimeout(() => finish(() => reject(new Error('時間内に終わりませんでした'))), TOOL_TIMEOUT)
  ipcMain.on('mcp:reply', onReply)
  window.webContents.send('mcp:call', id, name, args)
})
let stopMcp = null
const applyMcp = async () => {
  if (allowMcp && !stopMcp) stopMcp = await listen(userData, callTool)
  else if (!allowMcp && stopMcp) { const stop = stopMcp; stopMcp = null; await stop() }
}
/** AIの設定に書く起動方法。開発中は、Electronにこのフォルダを渡す */
const mcpCommand = () => ({ command: process.execPath, args: app.isPackaged ? ['--mcp'] : [base, '--mcp'] })
const mcpInfo = () => ({ on: stopMcp !== null, ...mcpCommand() })
ipcMain.handle('mcp:info', mcpInfo)
ipcMain.handle('mcp:set', async (_, on) => {
  allowMcp = on === true
  await savePreferences()
  await applyMcp()
  return mcpInfo()
})
ipcMain.handle('mcp:bundle', async (event) => {
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    defaultPath: 'medical-shift.mcpb', filters: [{ name: 'Claude Desktop の拡張機能', extensions: ['mcpb'] }],
  })
  if (canceled) return false
  await writeFile(filePath, bundle({ ...mcpCommand(), version: app.getVersion() }))
  return true
})
app.on('will-quit', (e) => {
  if (!stopMcp) return
  e.preventDefault()
  const stop = stopMcp
  stopMcp = null
  void stop().finally(() => app.quit())
})

// 2つ同時に開くと互いの保存を消してしまうため、1つだけにする
if (!app.requestSingleInstanceLock()) app.exit()
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows()
  if (window?.isMinimized()) window.restore()
  window?.focus()
})

app.whenReady().then(async () => {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url)
    const file = path.join(root, decodeURIComponent(pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs') },
  })
  window.setMenuBarVisibility(false)
  window.webContents.on('will-navigate', (e) => { if (!e.url.startsWith('app://local/')) e.preventDefault() })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'app://local/licenses.txt') return { action: 'allow' }
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // 画面は保存を待たずに変更を表示するため、書き終わってから閉じる。画面が応答しないときは5秒で閉じる
  let saved = false
  window.on('close', (e) => {
    if (saved) return
    e.preventDefault()
    const close = () => { if (saved) return; saved = true; clearTimeout(timer); if (!window.isDestroyed()) window.close() }
    const timer = setTimeout(close, 5000)
    ipcMain.once('app:saved', close)
    window.webContents.send('app:closing')
  })
  window.loadURL('app://local/')

  const stored = await readFile(preferences, 'utf8').then((t) => JSON.parse(t), () => ({}))
  autoUpdate = stored.autoUpdate !== false
  allowMcp = stored.allowMcp === true
  await applyMcp().catch((e) => console.error(e))
  const check = () => { if (autoUpdate) void updater.check() }
  check()
  setInterval(check, 24 * 60 * 60 * 1000)
})
app.on('window-all-closed', () => app.quit())
