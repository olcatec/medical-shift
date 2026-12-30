// AIからの接続口。標準入出力でMCPを話し、処理は起動中のアプリに頼む。
// アプリが閉じていても一覧は返し、使ったときに「アプリを開いてください」と伝える
import { app } from 'electron'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { request } from './bridge.js'
import { serve } from '../dist-mcp/stdio.js'

const dir = app.getPath('userData')
// 開いているアプリと、作業用のファイルを取り合わないようにする
app.setPath('sessionData', path.join(os.tmpdir(), 'medical-shift-mcp'))
app.disableHardwareAcceleration()

// Windowsの画面つきアプリでは process.stdin がすぐ閉じるため、直接開く
const input = new net.Socket({ fd: 0, readable: true, writable: false })
input.on('end', () => app.exit(0)).on('error', () => app.exit(0))
process.stdout.on('error', () => app.exit(0))
serve({ input, output: process.stdout, version: app.getVersion(), call: (name, args) => request(dir, name, args) })
