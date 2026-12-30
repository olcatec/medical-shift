// クラウド版の接続口（Cloud Functions）。functions/index.js にまとめて反映する（docs/ai.md を参照）
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import loadHighs from 'highs'
import { version } from '../../package.json'
import { solve } from '../solver/solve.ts'
import { createCloudHandler } from './cloud.ts'
import { isActive, openAs } from './openAs.ts'

process.env.TZ = 'Asia/Tokyo' // 今月と締切の表示に使う
const admin = initializeApp()
const project = process.env.GCLOUD_PROJECT!
const origin = process.env.APP_ORIGIN || `https://${project}.web.app`

const prepare = async () => {
  const res = await fetch(`https://${project}.web.app/__/firebase/init.json`)
  if (!res.ok) throw new Error('Firebaseの設定を読み込めません')
  const config = await res.json() as object
  return createCloudHandler({
    origin, version, db: getFirestore(admin),
    clientHosts: (process.env.MCP_CLIENT_HOSTS || 'claude.ai,claude.com,chatgpt.com,openai.com').split(',').map((h) => h.trim()).filter(Boolean),
    verifyIdToken: (token) => getAuth(admin).verifyIdToken(token, true),
    openAs: async (uid) => !(await isActive(getAuth(admin), uid)) ? null : openAs(config, await getAuth(admin).createCustomToken(uid)),
    // 公開先（Firebase Hosting）は60秒で打ち切るため、余裕を持って終える
    solve: async (p) => solve(await loadHighs(), p, { timeLimit: 40 }),
  })
}
let handler: ReturnType<typeof prepare> | null = null

// 自動作成の計算中はほかの頼みに応えられないため、1つずつ受け、足りなければ台数を増やす
export const mcp = onRequest({ region: 'asia-northeast1', memory: '1GiB', cpu: 1, concurrency: 1, maxInstances: 10, timeoutSeconds: 60, invoker: 'public' }, async (req, res) => {
  handler ??= prepare()
  const handle = await handler.catch((e) => { handler = null; throw e })
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
  const response = await handle(new Request(new URL(req.originalUrl, origin), {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : new Uint8Array(req.rawBody) }))
  res.status(response.status)
  response.headers.forEach((v, k) => { res.setHeader(k, v) })
  res.end(Buffer.from(await response.arrayBuffer()))
})
