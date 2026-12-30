import {
  createMcpHandler, getOAuthProtectedResourceMetadataUrl, OAuthError, OAuthErrorCode, oauthMetadataResponse, requireBearerAuth,
} from '@modelcontextprotocol/server'
import { doc, getDocFromServer, type Firestore } from 'firebase/firestore'
import { openFirestoreStore } from '../data/firestore.ts'
import type { FacilityDoc, MemberDoc } from '../data/schema.ts'
import { OAuthFailure, openOAuth, SCOPE, type OAuthOptions } from './oauth.ts'
import { createServer } from './server.ts'
import { callTool, toolsFor, type ToolContext } from './tools.ts'

export interface CloudOptions extends OAuthOptions {
  version: string
  /** 本人としてFirestoreを開く。権限ルールは、画面から使うときと同じように働く。アカウントが消されたか、止められていれば null */
  openAs(uid: string): Promise<{ db: Firestore; close(): Promise<void> } | null>
  solve: ToolContext['solve']
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })

/** クラウド版の /mcp、/oauth/*、/.well-known/* に応える */
export function createCloudHandler(o: CloudOptions): (request: Request) => Promise<Response> {
  const oauth = openOAuth(o)
  const resourceUrl = new URL(oauth.resource)
  const gate = requireBearerAuth({
    expectedResource: resourceUrl, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceUrl),
    verifier: { async verifyAccessToken(token) {
      const g = await oauth.verify(token)
      if (!g) throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is invalid or expired')
      return { token, clientId: g.clientId, scopes: [SCOPE], expiresAt: g.expiresAt, resource: resourceUrl, extra: { id: g.id, uid: g.uid, facilityId: g.facilityId } }
    } },
  })

  async function mcp(request: Request): Promise<Response> {
    const auth = await gate(request)
    if (auth instanceof Response) return auth
    const { id, uid, facilityId } = auth.extra as { id: string; uid: string; facilityId: string }
    const user = await o.openAs(uid)
    if (!user) {
      await oauth.revoke(id)
      return json({ error: 'invalid_token', error_description: 'The account no longer exists' }, 401)
    }
    try {
      const at = (path = '') => doc(user.db, `facilities/${facilityId}${path}`)
      // 所属がなければ、ルールが読み取りを断る
      const [facility, member] = await Promise.all([getDocFromServer(at()), getDocFromServer(at(`/members/${uid}`))])
        .then((d) => [d[0].data() as FacilityDoc | undefined, d[1].data() as MemberDoc | undefined] as const, (e) => {
          if (e?.code === 'permission-denied') return []
          throw e
        })
      if (!facility || !member || facility.suspended || !facility.mcp) return json({ error: 'access_denied', error_description: 'この病院では、AIとの接続が許可されていません' }, 403)
      const context: ToolContext = { store: openFirestoreStore(user.db, facilityId), role: member.role, staffId: member.staffId, facilityName: facility.name, solve: o.solve }
      const handler = createMcpHandler(() => createServer(toolsFor(context), o.version, (name, args) => callTool(context, name, args).catch((e) => {
        if (e?.code === 'permission-denied') throw new Error('この操作をする権限がありません')
        if (typeof e?.code === 'string') { console.error(name, e.code); throw new Error('データを読み書きできませんでした。少し待ってから、もう一度試してください') }
        throw e
      })), { maxSubscriptions: 0 })
      const response = await handler.fetch(request, { authInfo: auth })
      // 返し終わるまで接続を閉じないよう、最後まで読んでから返す
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', 'no-store')
      return new Response(response.body && await response.arrayBuffer(), { status: response.status, headers })
    } finally {
      await user.close()
    }
  }

  return async (request) => {
    const { pathname, searchParams } = new URL(request.url)
    const metadata = oauthMetadataResponse(request, { oauthMetadata: oauth.metadata, resourceServerUrl: resourceUrl, scopesSupported: [SCOPE], resourceName: 'シフト作成',
      dangerouslyAllowInsecureIssuerUrl: resourceUrl.hostname === '127.0.0.1' })
    if (metadata) return metadata
    try {
      if (pathname === '/mcp') {
        // ブラウザーで開いた無関係なサイトからは使わせない
        const from = request.headers.get('origin')
        if (from && from !== o.origin && !(URL.canParse(from) && o.clientHosts.some((h) => new URL(from).hostname === h || new URL(from).hostname.endsWith(`.${h}`)))) return json({ error: 'forbidden_origin' }, 403)
        return await mcp(request)
      }
      if (pathname === '/oauth/request' && request.method === 'GET') {
        const { clientHost, redirectHost, local } = await oauth.checkRequest(Object.fromEntries(searchParams))
        return json({ clientHost, redirectHost, local })
      }
      if (pathname === '/oauth/decide' && request.method === 'POST') {
        const idToken = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? ''
        return json({ redirect: await oauth.decide(idToken, await request.json().then((v) => v ?? {}, () => ({}))) })
      }
      if (pathname === '/oauth/token' && request.method === 'POST') return json(await oauth.token(new URLSearchParams(await request.text())))
      return json({ error: 'not_found' }, 404)
    } catch (e) {
      if (e instanceof OAuthFailure) return json({ error: e.code, error_description: e.message }, e.status)
      console.error(pathname, e instanceof Error ? e.message : e)
      return json({ error: 'server_error' }, 500)
    }
  }
}
