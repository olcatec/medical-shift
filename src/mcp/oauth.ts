import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DecodedIdToken } from 'firebase-admin/auth'
import type { Firestore } from 'firebase-admin/firestore'

/**
 * AIサービスが、利用者の許可を得て接続するための認可（OAuth 2.1）。
 * - 相手は、自分の情報をURLで公開しているサービス（Client ID Metadata Document）のうち、許可した場所のものに限る
 * - 発行した文字列は保存せず、照合用の値（SHA-256）だけを残す
 */
export interface OAuthOptions {
  db: Firestore
  /** 公開先のURL。末尾の / は付けない */
  origin: string
  /** 接続を認める相手の場所。サブドメインを含む */
  clientHosts: string[]
  verifyIdToken(token: string): Promise<Pick<DecodedIdToken, 'uid'>>
  fetch?: typeof fetch
  now?: () => number
}
/** mcpGrants に置く、1つの接続。本人が一覧と取り消しをできる */
export interface GrantDoc {
  uid: string
  facilityId: string
  clientId: string
  clientHost: string
  createdAt: Date
  usedAt: Date
  /** 新しい順。更新の行き違いに備えて、古いものも、次を発行してから短い間だけ使える */
  tokens: { access: string; refresh: string; at: number }[]
}

const SECOND = 1000, MINUTE = 60 * SECOND, DAY = 24 * 60 * MINUTE
const CODE_LIFE = 5 * MINUTE, ACCESS_LIFE = 60 * MINUTE, GRANT_LIFE = 90 * DAY, OVERLAP = MINUTE
export const SCOPE = 'shift'

export class OAuthFailure extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status }
}
const hash = (v: string) => createHash('sha256').update(v).digest('base64url')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const secret = () => randomBytes(32).toString('base64url')
const isLoopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
const parseUrl = (v: string) => (URL.canParse(v) ? new URL(v) : null)

/** 手元で動くAI（Claude Codeなど）は毎回ポートが変わるため、自分のPC宛てに限りポートを無視する */
export function redirectMatches(registered: string, given: string): boolean {
  if (registered === given) return true
  const [a, b] = [parseUrl(registered), parseUrl(given)]
  return !!a && !!b && isLoopback(a) && isLoopback(b) && !b.username && !b.password && !b.hash
    && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search
}

export function openOAuth(o: OAuthOptions) {
  const { db, origin } = o
  const now = o.now ?? Date.now
  const resource = `${origin}/mcp`
  const codes = db.collection('mcpCodes'), grants = db.collection('mcpGrants')
  const cache = new Map<string, { at: number; redirects: string[] }>()

  const metadata = {
    issuer: origin,
    authorization_endpoint: `${origin}/connect`,
    token_endpoint: `${origin}/oauth/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    scopes_supported: [SCOPE],
  }

  /** 相手が公開している情報を読み、戻り先の一覧を得る */
  async function clientRedirects(clientId: string): Promise<string[]> {
    const url = parseUrl(clientId)
    if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || url.pathname === '/'
      || !o.clientHosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
      throw new OAuthFailure('invalid_client', 'このサービスからの接続は許可されていません')
    }
    const cached = cache.get(clientId)
    if (cached && now() - cached.at < 10 * MINUTE) return cached.redirects
    const unreadable = new OAuthFailure('invalid_client', '接続するサービスの情報を確認できませんでした')
    const res = await (o.fetch ?? fetch)(clientId, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } })
      .catch(() => { throw unreadable })
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > 65536) throw unreadable
    const doc = await res.text().then((t) => (t.length > 65536 ? null : JSON.parse(t))).catch(() => null)
    if (!doc || doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) throw unreadable
    const redirects = (doc.redirect_uris as unknown[]).filter((r): r is string => typeof r === 'string')
    if (cache.size > 100) cache.clear()
    cache.set(clientId, { at: now(), redirects })
    return redirects
  }

  /** 許可の画面を出す前と、許可を受け取ったときの両方で確かめる */
  async function checkRequest(q: Record<string, unknown>) {
    const text = (k: string) => (typeof q[k] === 'string' ? q[k] : '')
    const clientId = text('client_id'), redirectUri = text('redirect_uri')
    if (!(await clientRedirects(clientId)).some((r) => redirectMatches(r, redirectUri))) throw new OAuthFailure('invalid_request', '戻り先のURLが、登録されたものと違います')
    const target = parseUrl(redirectUri)!
    if (target.protocol !== 'https:' && !isLoopback(target)) throw new OAuthFailure('invalid_request', '戻り先のURLが安全ではありません')
    if (text('response_type') !== 'code') throw new OAuthFailure('unsupported_response_type', '対応していない接続方法です')
    if (text('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(text('code_challenge'))) throw new OAuthFailure('invalid_request', '接続の検証に必要な値がありません')
    if (text('resource').replace(/\/$/, '') !== resource) throw new OAuthFailure('invalid_target', `接続先のURLが違います。${resource} を指定してください`)
    return { clientId, redirectUri, challenge: text('code_challenge'), state: text('state'),
      clientHost: new URL(clientId).hostname, redirectHost: target.hostname, local: isLoopback(target) }
  }
  const back = (redirectUri: string, params: Record<string, string>) => {
    const url = new URL(redirectUri)
    for (const [k, v] of Object.entries({ ...params, iss: origin })) if (v) url.searchParams.set(k, v)
    return url.href
  }

  /** 許可の画面からの答えを受け、相手へ戻るURLを返す */
  async function decide(idToken: string, body: Record<string, unknown>): Promise<string> {
    const { uid } = await o.verifyIdToken(idToken).catch(() => { throw new OAuthFailure('access_denied', 'ログインし直してください', 401) })
    const request = await checkRequest(body)
    if (body.allow !== true) return back(request.redirectUri, { error: 'access_denied', state: request.state })
    const facilityId = typeof body.facilityId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(body.facilityId) ? body.facilityId : ''
    const facility = facilityId ? db.collection('facilities').doc(facilityId) : null
    const [member, info] = facility ? await Promise.all([facility.collection('members').doc(uid).get(), facility.get()]) : []
    if (!member?.exists || info?.get('suspended') !== false || info.get('mcp') !== true) {
      throw new OAuthFailure('access_denied', 'この病院では、AIとの接続が許可されていません。管理者に確認してください', 403)
    }
    // 使われなかったものを片付ける
    const [oldCodes, mine] = await Promise.all([codes.where('expiresAt', '<', now()).limit(50).get(), grants.where('uid', '==', uid).get()])
    const expired = mine.docs.filter((d) => now() - ((d.data() as GrantDoc).tokens[0]?.at ?? 0) > GRANT_LIFE)
    await Promise.all([...oldCodes.docs, ...expired].map((d) => d.ref.delete()))

    const code = secret()
    const { clientId, clientHost, redirectUri, challenge } = request
    await codes.doc(hash(code)).set({ uid, facilityId, clientId, clientHost, redirectUri, challenge, expiresAt: now() + CODE_LIFE })
    return back(redirectUri, { code, state: request.state })
  }

  const issue = (id: string) => {
    const access = `${id}.${secret()}`, refresh = `${id}.${secret()}`
    return { saved: { access: hash(access), refresh: hash(refresh), at: now() },
      reply: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_LIFE / SECOND, refresh_token: refresh, scope: SCOPE } }
  }
  const invalid = () => new OAuthFailure('invalid_grant', 'The grant is invalid, expired, or revoked')
  const grantRef = (token: string) => {
    const id = token.split('.')[0]!
    return /^[A-Za-z0-9]{10,40}$/.test(id) ? grants.doc(id) : null
  }

  async function token(form: URLSearchParams) {
    const get = (k: string) => form.get(k) ?? ''
    if (form.has('resource') && get('resource').replace(/\/$/, '') !== resource) throw new OAuthFailure('invalid_target', 'Unknown resource')
    if (get('grant_type') === 'authorization_code') {
      const ref = codes.doc(hash(get('code'))), grant = grants.doc()
      const issued = issue(grant.id)
      const ok = await db.runTransaction(async (t) => {
        const c = (await t.get(ref)).data()
        if (!c) return false
        t.delete(ref) // 合わなくても、同じ値を二度は試させない
        if (c.expiresAt < now() || c.clientId !== get('client_id') || c.redirectUri !== get('redirect_uri') || !same(c.challenge, hash(get('code_verifier')))) return false
        t.set(grant, { uid: c.uid, facilityId: c.facilityId, clientId: c.clientId, clientHost: c.clientHost,
          createdAt: new Date(now()), usedAt: new Date(now()), tokens: [issued.saved] } satisfies GrantDoc)
        return true
      })
      if (!ok) throw invalid()
      return issued.reply
    }
    if (get('grant_type') === 'refresh_token') {
      const ref = grantRef(get('refresh_token'))
      if (!ref) throw invalid()
      const issued = issue(ref.id), given = hash(get('refresh_token'))
      const ok = await db.runTransaction(async (t) => {
        const g = (await t.get(ref)).data() as GrantDoc | undefined
        if (!g || g.clientId !== get('client_id')) return false
        const n = g.tokens.findIndex((x) => same(x.refresh, given))
        const usable = n === 0 ? now() - g.tokens[0]!.at < GRANT_LIFE : n > 0 && now() - g.tokens[n - 1]!.at <= OVERLAP
        if (!usable) {
          t.delete(ref) // 使用済みのものが使われた。盗まれたおそれがあるため、接続ごと取り消す
          return false
        }
        const recent = g.tokens.filter((_, i) => i === 0 || now() - g.tokens[i - 1]!.at <= OVERLAP)
        t.update(ref, { tokens: [issued.saved, ...recent].slice(0, 20), usedAt: new Date(now()) })
        return true
      })
      if (!ok) throw invalid()
      return issued.reply
    }
    throw new OAuthFailure('unsupported_grant_type', 'Unsupported grant_type')
  }

  /** 接続の持ち主を返す。使えなければ null */
  async function verify(access: string): Promise<{ id: string; uid: string; facilityId: string; clientId: string; expiresAt: number } | null> {
    const g = (await grantRef(access)?.get())?.data() as GrantDoc | undefined
    const found = g?.tokens.find((x) => same(x.access, hash(access)))
    if (!g || !found || now() - found.at > ACCESS_LIFE) return null
    return { id: access.split('.')[0]!, uid: g.uid, facilityId: g.facilityId, clientId: g.clientId, expiresAt: Math.floor((found.at + ACCESS_LIFE) / SECOND) }
  }
  const revoke = (id: string) => grants.doc(id).delete()
  return { resource, metadata, checkRequest, decide, token, verify, revoke }
}
