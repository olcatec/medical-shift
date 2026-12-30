import { app, BrowserWindow, net, protocol } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// file:// ではモジュールWorkerとWasmを読めないため、専用の app:// で配信する
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

const root = path.join(import.meta.dirname, '..', 'dist')

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url)
    const file = path.join(root, decodeURIComponent(pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  const window = new BrowserWindow({ width: 1280, height: 860 })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.loadURL('app://local/')
})
app.on('window-all-closed', () => app.quit())
