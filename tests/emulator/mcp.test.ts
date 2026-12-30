import { randomUUID } from 'node:crypto'
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider, type OAuthTokens } from '@modelcontextprotocol/client'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { setLogLevel } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addMonths, thisMonth } from '../../src/domain/calendar.ts'
import { defaultSettings, newSection } from '../../src/domain/setup.ts'
import { createCloudHandler } from '../../src/mcp/cloud.ts'
import { isActive, openAs } from '../../src/mcp/openAs.ts'
import { openAccess } from '../../src/data/access.ts'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18180'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19199'
setLogLevel('silent')
// 画面の通し操作と同じプロジェクト（実際の権限ルールが入っている）を使い、病院を分ける
const PROJECT = 'demo-medical-shift', ORIGIN = 'https://shift.example', CLIENT = 'https://claude.ai/oauth/client.json', CALLBACK = 'https://claude.ai/callback'
const MINUTE = 60_000
const admin = initializeApp({ projectId: PROJECT }, 'mcp-test')
const db = getFirestore(admin), auth = getAuth(admin)
const emulator = { auth: '127.0.0.1:19199', firestore: '127.0.0.1:18180' }
const config = { projectId: PROJECT, apiKey: 'demo' }
const month = addMonths(thisMonth(), 1)
let clock = 0
const fetchClient = vi.fn(async (url: any, _init?: RequestInit) => Response.json({ client_id: String(url), client_name: 'Claude', redirect_uris: [CALLBACK, 'http://localhost/callback'] }))
const handle = createCloudHandler({
  origin: ORIGIN, version: 'test', db, clientHosts: ['claude.ai'], now: () => Date.now() + clock, fetch: fetchClient as typeof fetch,
  verifyIdToken: (t) => auth.verifyIdToken(t), openAs: async (uid) => !(await isActive(auth, uid)) ? null : openAs(config, await auth.createCustomToken(uid), emulator),
  solve: async () => { throw new Error('not used') },
})
const send = (path: string, init?: RequestInit) => handle(new Request(new URL(path, ORIGIN), init))

let fid = '', uids: Record<string, string> = {}
const idToken = async (uid: string) => {
  const res = await fetch(`http://${emulator.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: await auth.createCustomToken(uid), returnSecureToken: true }) })
  return ((await res.json()) as { idToken: string }).idToken
}
beforeAll(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterAll(() => deleteApp(admin))
beforeEach(async () => {
  clock = 0
  fid = `mcp-${randomUUID()}`
  uids = { admin: `admin-${fid}`, staff: `staff-${fid}`, other: `other-${fid}` }
  const f = db.collection('facilities').doc(fid)
  const batch = db.batch()
  batch.set(f, { name: '接続病院', suspended: false, mcp: true })
  batch.set(f.collection('members').doc(uids.admin!), { uid: uids.admin, role: 'admin', staffId: null, name: 'A', email: '' })
  batch.set(f.collection('members').doc(uids.staff!), { uid: uids.staff, role: 'staff', staffId: 's1', name: 'S', email: '' })
  batch.set(f.collection('settings').doc('main'), { ...defaultSettings(), setupStep: null, sections: [newSection('dialysis', '透析', { weekday: 1 })] })
  for (const s of ['s1', 's2']) {
    batch.set(f.collection('staff').doc(s), { name: `技士 ${s}`, order: 0, active: true })
    batch.set(f.collection('skills').doc(s), { levels: { dialysis: 3 }, canNight: true, canOnCall: true, keepSection: false })
  }
  batch.set(f.collection('periods').doc(month), { deadline: new Date(Date.now() + 86_400_000), offTarget: 9 })
  await batch.commit()
})

/** 公式クライアントの認可の流れに、許可の画面での操作だけを代わりに行う */
function connector(user: string, allow = true) {
  const saved: { tokens?: OAuthTokens; verifier?: string; url?: URL } = {}
  const provider: OAuthClientProvider = {
    redirectUrl: CALLBACK, clientMetadataUrl: CLIENT,
    clientMetadata: { client_name: 'Claude', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' },
    clientInformation: () => ({ client_id: CLIENT }), saveClientInformation: () => {}, state: () => 'state-1',
    tokens: () => saved.tokens, saveTokens: (t) => { saved.tokens = t },
    redirectToAuthorization: (u) => { saved.url = u }, saveCodeVerifier: (v) => { saved.verifier = v }, codeVerifier: () => saved.verifier!,
  }
  const calls: string[] = []
  const transport = () => new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { authProvider: provider,
    fetch: async (url, init) => { const res = await handle(new Request(url, init)); calls.push(`${res.status} ${new URL(url).pathname}`); return res } })
  async function decide(facilityId = fid) {
    const res = await send('/oauth/decide', { method: 'POST', headers: { Authorization: `Bearer ${await idToken(uids[user]!)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...Object.fromEntries(saved.url!.searchParams), allow, facilityId }) })
    const body = await res.json() as { redirect?: string; error_description?: string }
    return { status: res.status, body }
  }
  /** 新しい版の仕様（auto）と、これまでの仕様（legacy）のどちらでもつなぐ */
  async function connect(mode: 'auto' | 'legacy' = 'auto') {
    const client = () => new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } })
    if (!saved.tokens) {
      const first = transport()
      await expect(client().connect(first)).rejects.toThrow(UnauthorizedError)
      const { body } = await decide()
      const back = new URL(body.redirect!)
      expect([back.origin + back.pathname, back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual([CALLBACK, 'state-1', ORIGIN])
      await first.finishAuth(back.searchParams)
    }
    const c = client()
    await c.connect(transport())
    return c
  }
  return { saved, calls, connect, decide, transport }
}
const text = async (c: Client, name: string, args = {}) => {
  const r = await c.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] }
  return `${r.isError ? 'ERROR ' : ''}${r.content[0]!.text}`
}
const tokenRequest = (form: Record<string, string>) => send('/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: CLIENT, ...form }) })

describe('AIとの接続（クラウド版）', () => {
  it.each(['auto', 'legacy'] as const)('公式クライアントで許可を得て、スタッフの権限で使える（%s）', async (mode) => {
    const c = await connector('staff').connect(mode)
    expect(c.getNegotiatedProtocolVersion()).toBe(mode === 'auto' ? '2026-07-28' : '2025-11-25')
    expect((await c.listTools()).tools.map((t) => t.name)).toEqual(['get_overview', 'get_schedule', 'get_my_requests', 'set_my_requests'])
    expect(await text(c, 'get_overview')).toContain('病院: 接続病院\n権限: スタッフ\n本人: 技士 s1')
    expect(await text(c, 'set_my_requests', { month, changes: [{ day: 5, type: 'offWish' }] })).toContain('5日 できれば休み')
    const saved = await db.doc(`facilities/${fid}/requests/${month}_s1`).get()
    expect(saved.data()).toEqual({ month, staffId: 's1', days: { 5: 'offWish' } })
    await c.close()
  })

  it('管理者は全員の希望を見られ、権限が変わるとすぐに反映される', async () => {
    const c = await connector('admin').connect()
    expect(await text(c, 'get_requests', { month })).toContain('技士 s2: 未提出')
    expect(await text(c, 'set_requests', { month, staffId: 's2', changes: [{ day: 1, type: 'noNight' }] })).toContain('1日 当直・オンコール免除')
    await db.doc(`facilities/${fid}/members/${uids.admin}`).update({ role: 'staff' })
    await expect(text(c, 'get_requests', { month })).rejects.toThrow()
  })

  it.each<[string, () => Promise<unknown>]>([
    ['病院が接続の許可を外した', () => db.doc(`facilities/${fid}`).update({ mcp: false })],
    ['病院の利用が停止された', () => db.doc(`facilities/${fid}`).update({ suspended: true })],
    ['メンバーから外れた', () => db.doc(`facilities/${fid}/members/${uids.staff}`).delete()],
  ])('%sら、すぐに使えなくなる', async (_, change) => {
    const { saved, connect } = connector('staff')
    await connect()
    await change()
    const res = await send('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${saved.tokens!.access_token}` }, body: '{}' })
    expect(res.status).toBe(403)
  })

  it('本人だけが接続を一覧でき、取り消すと使えなくなる', async () => {
    const { saved, connect } = connector('staff')
    await connect()
    const mine = await openAs(config, await auth.createCustomToken(uids.staff!), emulator), other = await openAs(config, await auth.createCustomToken(uids.other!), emulator)
    const grants = await new Promise<{ id: string; clientHost: string }[]>((resolve, reject) => { openAccess(mine.db).watchGrants(uids.staff!, resolve, reject) })
    expect(grants.map((g) => g.clientHost)).toEqual(['claude.ai'])
    expect(JSON.stringify(grants)).not.toContain(saved.tokens!.access_token.split('.')[1])
    await expect(openAccess(other.db).deleteGrant(grants[0]!.id)).rejects.toMatchObject({ code: 'permission-denied' })
    await openAccess(mine.db).deleteGrant(grants[0]!.id)
    const res = await send('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${saved.tokens!.access_token}` }, body: '{}' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`)
    expect((await tokenRequest({ grant_type: 'refresh_token', refresh_token: saved.tokens!.refresh_token! })).status).toBe(400)
    await Promise.all([mine.close(), other.close()])
  })

  it('期限が切れたら更新し、使用済みの更新用の値が使われたら接続ごと取り消す', async () => {
    const { saved, connect, calls } = connector('staff')
    const c = await connect(), old = saved.tokens!
    clock = 61 * MINUTE
    calls.length = 0
    expect(await text(c, 'get_overview')).toContain('接続病院')
    expect(calls).toContain('200 /oauth/token')
    expect(saved.tokens!.refresh_token).not.toBe(old.refresh_token)
    const reuse = () => tokenRequest({ grant_type: 'refresh_token', refresh_token: old.refresh_token! })
    expect((await reuse()).status).toBe(200) // 行き違いのやり直しは、1分だけ認める
    clock += 2 * MINUTE
    const res = await reuse()
    expect([res.status, await res.json()]).toMatchObject([400, { error: 'invalid_grant' }])
  })
  it('1つ前の値が1分を過ぎて使われたら、今の値も使えなくなる', async () => {
    const { saved, connect } = connector('staff')
    await connect()
    const old = saved.tokens!.refresh_token!
    const next = await (await tokenRequest({ grant_type: 'refresh_token', refresh_token: old })).json() as OAuthTokens
    clock = 2 * MINUTE
    expect((await tokenRequest({ grant_type: 'refresh_token', refresh_token: old })).status).toBe(400)
    expect((await tokenRequest({ grant_type: 'refresh_token', refresh_token: next.refresh_token! })).status).toBe(400)
  })

  it('盗んだ人が続けて更新しても、本来の値が使われた時点で取り消す', async () => {
    const { saved, connect } = connector('staff')
    await connect()
    const refresh = async (refresh_token: string) => {
      const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token })
      return res.ok ? await res.json() as OAuthTokens : null
    }
    const old = saved.tokens!.refresh_token!, second = (await refresh(old))!, third = (await refresh(second.refresh_token!))!
    clock = 2 * MINUTE
    expect(await refresh(old)).toBeNull()
    expect(await refresh(third.refresh_token!)).toBeNull()
    expect((await send('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${third.access_token}` }, body: '{}' })).status).toBe(401)
  })
  it('アカウントが消されたら使えなくなり、作り直されることもない', async () => {
    const { saved, connect } = connector('staff')
    await connect()
    await auth.deleteUser(uids.staff!)
    const res = await send('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${saved.tokens!.access_token}` }, body: '{}' })
    expect(res.status).toBe(401)
    await expect(auth.getUser(uids.staff!)).rejects.toMatchObject({ code: 'auth/user-not-found' })
    expect((await db.collection('mcpGrants').where('uid', '==', uids.staff).get()).size).toBe(0)
  })

  it('許可しない場合と、許可できない人の場合', async () => {
    const no = connector('staff', false)
    await expect(new Client({ name: 't', version: '1' }).connect(no.transport())).rejects.toThrow(UnauthorizedError)
    expect(new URL((await no.decide()).body.redirect!).searchParams.get('error')).toBe('access_denied')
    const other = connector('other')
    await expect(new Client({ name: 't', version: '1' }).connect(other.transport())).rejects.toThrow(UnauthorizedError)
    for (const id of [fid, '', '../x', 'missing']) expect((await other.decide(id)).status).toBe(403)
    const bad = await send('/oauth/decide', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: '{}' })
    expect(bad.status).toBe(401)
  })

  it('発行前の値は、正しい相手と検証用の値でなければ使えず、一度しか使えない', async () => {
    const start = async () => {
      const c = connector('staff')
      await expect(new Client({ name: 't', version: '1' }).connect(c.transport())).rejects.toThrow(UnauthorizedError)
      const code = new URL((await c.decide()).body.redirect!).searchParams.get('code')!
      return { grant_type: 'authorization_code', code, code_verifier: c.saved.verifier!, redirect_uri: CALLBACK }
    }
    const changes: Record<string, string>[] = [{ code_verifier: 'x'.repeat(43) }, { redirect_uri: 'https://claude.ai/other' }, { client_id: 'https://claude.ai/other.json' }]
    for (const change of changes) {
      const form = await start()
      expect((await tokenRequest({ ...form, ...change })).status).toBe(400)
      expect((await tokenRequest(form)).status).toBe(400)
    }
    const late = await start()
    clock = 6 * MINUTE
    expect((await tokenRequest(late)).status).toBe(400)
    clock = 0
    const form = await start()
    expect((await Promise.all([tokenRequest(form), tokenRequest(form)])).map((r) => r.status).sort()).toEqual([200, 400])
  })

  it('許可していない相手、違う戻り先、別の接続先を断る', async () => {
    const good = { response_type: 'code', client_id: CLIENT, redirect_uri: CALLBACK, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', resource: `${ORIGIN}/mcp` }
    const status = async (q: object) => (await send(`/oauth/request?${new URLSearchParams({ ...good, ...q })}`)).status
    expect(await status({})).toBe(200)
    fetchClient.mockClear()
    for (const id of ['https://evil.example/c.json', 'https://claude.ai.evil.example/c', 'https://evilclaude.ai/c', 'http://claude.ai/c', 'https://claude.ai:8443/c', 'https://u@claude.ai/c', 'https://claude.ai/', 'https://127.0.0.1/c', 'x']) {
      expect(await status({ client_id: id })).toBe(400)
    }
    expect(fetchClient).not.toHaveBeenCalled()
    for (const q of [{ redirect_uri: 'https://evil.example/' }, { code_challenge_method: 'plain' }, { code_challenge: '' }, { resource: 'https://other.example/mcp' }, { response_type: 'token' }]) expect(await status(q)).toBe(400)
    fetchClient.mockResolvedValueOnce(Response.json({ client_id: 'https://claude.ai/other', redirect_uris: [CALLBACK] }))
    expect(await status({ client_id: 'https://claude.ai/fake' })).toBe(400)
  })

  it('無関係なサイトのブラウザーからは使えない', async () => {
    expect((await send('/mcp', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' })).status).toBe(403)
    expect((await send('/mcp', { method: 'POST', headers: { Origin: 'https://claude.ai' }, body: '{}' })).status).toBe(401)
  })
})
