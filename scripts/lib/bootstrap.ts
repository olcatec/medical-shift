import { createHash, randomInt } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const newId = () => Array.from({ length: 20 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
/** このアプリが最上位に置くコレクション */
const OWN = ['facilities', 'ownerInvites', 'platformAdmins', 'mcpCodes', 'mcpGrants', 'devices', 'calendars', 'platform', 'signups']

const databaseOf = (t: Target) => `projects/${t.projectId}/databases/${t.database ?? '(default)'}`

export interface Target {
  projectId: string
  token: string
  /** 共有のプロジェクトで使う、専用のデータベース */
  database?: string
  /** エミュレータを使う場合だけ指定する */
  host?: string
}

async function call<T>(t: Target, path: string, body: object): Promise<T> {
  const res = await fetch(`${t.host ?? 'https://firestore.googleapis.com'}/v1/${databaseOf(t)}/documents${path}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
  })
  if (!res.ok) throw Object.assign(new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status })
  return res.json() as Promise<T>
}

/**
 * プロジェクトを作った直後は、自分の権限が反映されるまで数分かかり、その間はAPIの確認が403になる。
 * 使えるようになるまで待ち、時間内に使えれば true を返す。
 */
export async function waitForAccess(t: Target, onWait: () => void, interval = 10_000, tries = 30): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i === 1) onWait()
    if (i > 0) await new Promise((r) => setTimeout(r, interval))
    const res = await fetch(`https://serviceusage.googleapis.com/v1/projects/${t.projectId}/services/firestore.googleapis.com`, {
      headers: { Authorization: `Bearer ${t.token}`, 'x-goog-user-project': t.projectId },
    })
    if (res.ok) return true
    if (res.status !== 403 && res.status !== 429 && res.status < 500) throw new Error(`Service Usage ${res.status}: ${(await res.text()).slice(0, 300)}`)
  }
  return false
}

export type ProjectState = 'empty' | 'installed' | 'foreign'

/** 別のアプリのデータがあるプロジェクトを、誤って上書きしないために調べる */
export async function inspect(t: Target): Promise<ProjectState> {
  let ids: string[]
  try {
    ids = (await call<{ collectionIds?: string[] }>(t, ':listCollectionIds', { pageSize: 100 })).collectionIds ?? []
  } catch (e) {
    const { status, message } = e as { status?: number; message: string }
    // データベースがまだない、またはAPIが未有効
    if (status === 404 || (status === 403 && /SERVICE_DISABLED|has not been used/.test(message))) return 'empty'
    throw e
  }
  if (ids.some((id) => !OWN.includes(id))) return 'foreign'
  return ids.includes('facilities') ? 'installed' : 'empty'
}

const text = (stringValue: string) => ({ stringValue })
const hash = (code: string) => text(createHash('sha256').update(code).digest('hex'))
/** 最初の管理者だけに渡すリンク。code は控えておらず、失くしたら作り直す */
export interface Owner { id: string; code: string }
export const ownerLink = (origin: string, o: Owner) => `${origin}/start/${o.id}/${o.code}`

/** 病院と、最初の管理者の招待を登録する */
export async function registerFacility(t: Target, name: string, ownerEmail: string): Promise<Owner> {
  const id = newId(), code = newId()
  const base = `${databaseOf(t)}/documents`
  const create = (path: string, fields: object) => ({ update: { name: `${base}/${path}`, fields }, currentDocument: { exists: false } })
  await call(t, ':commit', { writes: [
    create(`facilities/${id}`, { name: text(name), suspended: { booleanValue: false } }),
    create(`ownerInvites/${id}`, { email: text(ownerEmail), facilityName: text(name), codeHash: hash(code) }),
  ] })
  return { id, code }
}

/** まだ登録していない最初の管理者のために、リンクを作り直す。前のリンクは使えなくなる。email を渡すと宛先も変える */
export async function renewOwner(t: Target, email?: string): Promise<(Owner & { email: string })[]> {
  type Row = { document?: { name: string; fields: Record<string, { stringValue?: string }> } }
  const rows = await call<Row[]>(t, ':runQuery', { structuredQuery: { from: [{ collectionId: 'ownerInvites' }] } })
  const open = rows.flatMap((r) => (r.document && !r.document.fields.claimedBy ? [r.document] : []))
  if (email && open.length > 1) throw new Error('登録を待っている病院が複数あるため、宛先を変えられません')
  const owners = open.map((d) => ({ name: d.name, id: d.name.split('/').pop()!, code: newId(), email: email ?? d.fields.email?.stringValue ?? '' }))
  if (owners.length) await call(t, ':commit', { writes: owners.map((o) => ({
    update: { name: o.name, fields: { email: text(o.email), codeHash: hash(o.code) } }, updateMask: { fieldPaths: ['email', 'codeHash'] }, currentDocument: { exists: true } })) })
  return owners.map(({ id, code, email }) => ({ id, code, email }))
}

const SIGNUP = 'platform/signup'
/** 利用者が自分で病院を登録できるようにするか。権限ルールが、登録のたびに見る */
export async function setSignup(t: Target, open: boolean) {
  await call(t, ':commit', { writes: [{ update: { name: `${databaseOf(t)}/documents/${SIGNUP}`, fields: { open: { booleanValue: open } } } }] })
}
export async function signupOpen(t: Target): Promise<boolean> {
  const [row] = await call<{ found?: { fields?: { open?: { booleanValue?: boolean } } } }[]>(t, ':batchGet', { documents: [`${databaseOf(t)}/documents/${SIGNUP}`] })
  return row?.found?.fields?.open?.booleanValue === true
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const isProjectId = (v: string) => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v)
