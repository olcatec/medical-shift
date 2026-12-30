import { randomInt } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const newId = () => Array.from({ length: 20 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
/** このアプリが最上位に置くコレクション */
const OWN = ['facilities', 'ownerInvites', 'platformAdmins']

export interface Target {
  projectId: string
  token: string
  /** エミュレータを使う場合だけ指定する */
  host?: string
}

async function call<T>(t: Target, path: string, body: object): Promise<T> {
  const res = await fetch(`${t.host ?? 'https://firestore.googleapis.com'}/v1/projects/${t.projectId}/databases/(default)/documents${path}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
  })
  if (!res.ok) throw Object.assign(new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status })
  return res.json() as Promise<T>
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

/** 病院と、最初の管理者の招待を登録する。病院のIDを返す */
export async function registerFacility(t: Target, name: string, ownerEmail: string): Promise<string> {
  const id = newId()
  const base = `projects/${t.projectId}/databases/(default)/documents`
  const text = (stringValue: string) => ({ stringValue })
  const create = (path: string, fields: object) => ({ update: { name: `${base}/${path}`, fields }, currentDocument: { exists: false } })
  await call(t, ':commit', { writes: [
    create(`facilities/${id}`, { name: text(name), suspended: { booleanValue: false } }),
    create(`ownerInvites/${id}`, { email: text(ownerEmail), facilityName: text(name) }),
  ] })
  return id
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const isProjectId = (v: string) => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v)
