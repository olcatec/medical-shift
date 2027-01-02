// クラウド版の接続口を、反映するときと同じ形（まとめたファイルと functions の依存関係だけ）で動かす。
// 準備: npm run build:functions && npm ci --prefix functions
// 共有のプロジェクト用は、APP_DATABASE を指定してまとめ、2つ目の引数に shared を付ける。名前とデータベースだけを確かめる
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = path.resolve(process.argv[2] ?? 'functions')
const shared = process.argv[3] === 'shared'
const PROJECT = 'demo-medical-shift', ORIGIN = `https://${PROJECT}.web.app`

// 反映のときに firebase-tools が読む、関数の一覧
const child = spawn(process.execPath, [path.join(dir, 'node_modules/firebase-functions/lib/bin/firebase-functions.js'), dir], {
  cwd: dir, env: { ...process.env, PORT: '4191', FUNCTIONS_CONTROL_API: 'true', GCLOUD_PROJECT: PROJECT, FIREBASE_CONFIG: '{}' }, stdio: 'inherit' })
try {
  let list = ''
  for (const end = Date.now() + 30_000; !list && Date.now() < end;) {
    list = await fetch('http://127.0.0.1:4191/__/functions.yaml').then((r) => r.text(), () => '')
    if (!list) await new Promise((r) => setTimeout(r, 200))
  }
  const { endpoints } = JSON.parse(list)
  if (shared) {
    assert.deepEqual(Object.keys(endpoints).sort(), ['shiftCalendar', 'shiftNotify', 'shiftNotifyDeadline'])
    assert.equal(endpoints.shiftNotify.eventTrigger.eventFilters.database, process.env.APP_DATABASE)
    console.log('function (shared): ok')
    child.kill()
    process.exit(0)
  }
  assert.equal(endpoints.notify.eventTrigger.eventFilters.database, '(default)')
  assert.deepEqual(Object.keys(endpoints).sort(), ['calendar', 'mcp', 'notify', 'notifyDeadline'])
  assert.deepEqual([endpoints.notify.region, endpoints.notifyDeadline.scheduleTrigger.timeZone], [['asia-northeast1'], 'Asia/Tokyo'])
  assert.match(JSON.stringify(endpoints.notify.eventTrigger), /facilities\/\{fid\}\/notices\/\{id\}/)
  assert.deepEqual([endpoints.calendar.region, endpoints.calendar.httpsTrigger], [['asia-northeast1'], { invoker: ['public'] }])
  assert.deepEqual([endpoints.mcp.region, endpoints.mcp.concurrency, endpoints.mcp.httpsTrigger], [['asia-northeast1'], 1, { invoker: ['public'] }])
} finally {
  child.kill()
}

process.env.GCLOUD_PROJECT = PROJECT
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROJECT })
const CLIENT = 'https://claude.ai/client.json', CALLBACK = 'https://claude.ai/callback'
const realFetch = globalThis.fetch
globalThis.fetch = (async (url, init) => {
  if (String(url) === `${ORIGIN}/__/firebase/init.json`) return Response.json({ projectId: PROJECT, apiKey: 'demo' })
  if (String(url) === CLIENT) return Response.json({ client_id: CLIENT, redirect_uris: [CALLBACK] })
  return realFetch(url, init)
}) as typeof fetch
const { calendar, mcp } = await import(pathToFileURL(path.join(dir, 'index.js')).href)
const server = createServer(async (req: IncomingMessage & { rawBody?: Buffer; originalUrl?: string }, res: ServerResponse & { status?: (n: number) => void }) => {
  const parts: Buffer[] = []
  for await (const part of req) parts.push(part as Buffer)
  req.rawBody = Buffer.concat(parts)
  req.originalUrl = req.url
  res.status = (n) => { res.statusCode = n }
  ;(req.url!.startsWith('/calendar/') ? calendar : mcp)(req, res)
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`

const resource = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json() as { resource: string }
assert.equal(resource.resource, `${ORIGIN}/mcp`)
const metadata = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json() as Record<string, unknown>
assert.deepEqual([metadata.issuer, metadata.token_endpoint, metadata.client_id_metadata_document_supported], [ORIGIN, `${ORIGIN}/oauth/token`, true])
const refused = await fetch(`${base}/mcp`, { method: 'POST', body: '{}' })
assert.equal(refused.status, 401)
assert.match(refused.headers.get('www-authenticate')!, /oauth-protected-resource\/mcp/)
const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT, redirect_uri: CALLBACK, resource: `${ORIGIN}/mcp`, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' })
assert.deepEqual(await (await fetch(`${base}/oauth/request?${query}`)).json(), { clientHost: 'claude.ai', redirectHost: 'claude.ai', local: false })
query.set('client_id', 'https://example.com/client.json')
assert.equal((await fetch(`${base}/oauth/request?${query}`)).status, 400)
const missing = await fetch(`${base}/calendar/unknown.ics`)
assert.deepEqual([missing.status, missing.headers.get('cache-control')], [404, 'no-store'])
assert.equal((await fetch(`${base}/calendar/unknown.ics`, { method: 'POST' })).status, 405)
console.log('function: ok')
process.exit(0)
