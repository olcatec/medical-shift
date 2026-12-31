// 起動中のアプリと、AIからの接続口（別のプロセス）をつなぐ。
// 接続先と合言葉は、利用者本人だけが読めるデータフォルダに置き、アプリを閉じると消す。
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const MAX = 10_000_000
const infoFile = (dir) => path.join(dir, 'mcp.json')
const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** 1行のJSONを受け取る */
const readLine = (socket) => new Promise((resolve, reject) => {
  let text = ''
  socket.setEncoding('utf8')
  socket.on('data', (d) => {
    text += d
    const end = text.indexOf('\n')
    if (end >= 0) resolve(text.slice(0, end))
    else if (text.length > MAX) socket.destroy(new Error('too large'))
  })
  socket.on('error', reject)
  socket.on('close', () => reject(new Error('closed')))
})

/** アプリ側。call(name, args) の結果の文字列を返す。止める関数を返す */
export async function listen(dir, call) {
  const id = randomBytes(16).toString('hex'), token = randomBytes(32).toString('hex')
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\medical-shift-${id}` : path.join(os.tmpdir(), `medical-shift-${id}.sock`)
  const sockets = new Set()
  const server = net.createServer(async (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    try {
      const request = JSON.parse(await readLine(socket))
      if (!same(request.token, token)) return socket.destroy()
      const reply = await call(String(request.name), request.args).then((text) => ({ text }), (e) => ({ error: e instanceof Error ? e.message : String(e) }))
      socket.end(`${JSON.stringify(reply)}\n`)
    } catch {
      socket.destroy()
    }
  })
  await new Promise((resolve, reject) => { server.once('error', reject).listen(address, resolve) })
  await writeFile(infoFile(dir), JSON.stringify({ address, token }), { mode: 0o600 })
  return async () => {
    await rm(infoFile(dir), { force: true })
    for (const s of sockets) s.destroy()
    await new Promise((resolve) => server.close(resolve))
  }
}

export const NOT_RUNNING = 'シフト作成アプリに接続できません。アプリを開き、「設定」→「AIとの接続」の画面で接続を許可してから、もう一度試してください'

/** 接続口側。アプリに頼み、結果の文字列を受け取る */
export async function request(dir, name, args) {
  let socket
  try {
    const { address, token } = JSON.parse(await readFile(infoFile(dir), 'utf8'))
    socket = net.connect(address)
    await new Promise((resolve, reject) => { socket.once('connect', resolve).once('error', reject) })
    socket.write(`${JSON.stringify({ token, name, args })}\n`)
  } catch {
    throw new Error(NOT_RUNNING)
  }
  const reply = await readLine(socket).then((line) => JSON.parse(line), () => { throw new Error('アプリとの接続が切れました。もう一度試してください') })
  socket.destroy()
  if (reply.error !== undefined) throw new Error(reply.error)
  return reply.text
}
