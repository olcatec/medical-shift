import { app, BrowserWindow, ipcMain, net, protocol } from 'electron'
import { open, readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// file:// ではモジュールWorkerとWasmを読めないため、専用の app:// で配信する
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

const root = path.join(import.meta.dirname, '..', 'dist')

const dataFile = () => path.join(app.getPath('userData'), 'data.json')

ipcMain.handle('data:load', async () => {
  try {
    return await readFile(dataFile(), 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
})
// 途中で電源が切れても壊れないよう、別ファイルに書き終えてから置き換える
ipcMain.handle('data:save', async (_, text) => {
  const temp = `${dataFile()}.tmp`
  const file = await open(temp, 'w')
  try {
    await file.writeFile(text, 'utf8')
    await file.sync()
  } finally {
    await file.close()
  }
  await rename(temp, dataFile())
})

// 2つ同時に開くと互いの保存を消してしまうため、1つだけにする
if (!app.requestSingleInstanceLock()) app.exit()
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows()
  if (window?.isMinimized()) window.restore()
  window?.focus()
})

app.whenReady().then(() => {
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
  window.webContents.on('will-navigate', (e) => { if (!e.url.startsWith('app://local/')) e.preventDefault() })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.loadURL('app://local/')
})
app.on('window-all-closed', () => app.quit())
