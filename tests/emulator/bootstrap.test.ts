import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { inspect, isEmail, isProjectId, ownerLink, registerFacility, renewOwner, setSignup, signupOpen } from '../../scripts/lib/bootstrap.ts'

const HOST = 'http://127.0.0.1:18180'
const target = (projectId: string) => ({ projectId, token: 'owner', host: HOST })
const put = (projectId: string, path: string) => fetch(`${HOST}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
  method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: {} }) })

describe('導入コマンド', () => {
  it('空のプロジェクトに登録すると、導入済みと判定する', async () => {
    const t = target(`demo-setup-${Date.now()}`)
    expect(await inspect(t)).toBe('empty')
    const owner = await registerFacility(t, '病院', 'a@example.com')
    expect(ownerLink('https://x.test', owner)).toMatch(/^https:\/\/x\.test\/start\/[A-Za-z0-9]{20}\/[A-Za-z0-9]{20}$/)
    expect(await inspect(t)).toBe('installed')
    await put(t.projectId, 'devices/1') // 通知を使い始めても、別のアプリとは見なさない
    expect(await inspect(t)).toBe('installed')
  })
  it('管理者用のリンクを作り直せる。登録が済んでいれば作らない', async () => {
    const t = target(`demo-renew-${Date.now()}`)
    const { id, code } = await registerFacility(t, '病院', 'a@example.com')
    const read = async () => (await (await fetch(`${HOST}/v1/projects/${t.projectId}/databases/(default)/documents/ownerInvites/${id}`, { headers: { Authorization: 'Bearer owner' } })).json() as { fields: Record<string, { stringValue: string }> }).fields
    const sha = (v: string) => createHash('sha256').update(v).digest('hex')
    expect((await read()).codeHash!.stringValue).toBe(sha(code))
    expect(JSON.stringify(await read())).not.toContain(code)
    const [next] = await renewOwner(t, 'b@example.com')
    expect(next!.code).not.toBe(code)
    const now = await read()
    expect([now.codeHash!.stringValue, now.email!.stringValue, now.facilityName!.stringValue]).toEqual([sha(next!.code), 'b@example.com', '病院'])
    await fetch(`${HOST}/v1/projects/${t.projectId}/databases/(default)/documents/ownerInvites/${id}?updateMask.fieldPaths=claimedBy`, {
      method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { claimedBy: { stringValue: 'u' } } }) })
    expect(await renewOwner(t)).toEqual([])
  })
  it('利用者による登録の受け付けを、切り替えられる', async () => {
    const t = target(`demo-signup-${Date.now()}`)
    expect(await signupOpen(t)).toBe(false)
    await setSignup(t, true)
    expect(await signupOpen(t)).toBe(true)
    expect(await inspect(t)).toBe('empty') // 別のアプリとは見なさない
    await setSignup(t, false)
    expect(await signupOpen(t)).toBe(false)
  })
  it('別のアプリのデータがあれば、上書きしないよう区別する', async () => {
    const t = target(`demo-foreign-${Date.now()}`)
    await put(t.projectId, 'orders/1')
    expect(await inspect(t)).toBe('foreign')
    await put(t.projectId, 'facilities/1')
    expect(await inspect(t)).toBe('foreign')
  })
  it('別のアプリも使うプロジェクトでは、専用のデータベースだけに登録する', async () => {
    const t = target(`demo-shared-${Date.now()}`), own = { ...t, database: 'shift' }
    await put(t.projectId, 'orders/1')
    expect(await inspect(own)).toBe('empty')
    await registerFacility(own, '病院', 'a@example.com')
    expect(await inspect(own)).toBe('installed')
    expect(await renewOwner(own)).toHaveLength(1)
    // 相手のデータベースには書き込まない
    expect(await renewOwner(t)).toEqual([])
  })
  it('入力の形式を確かめる', () => {
    expect([isEmail('a@b.jp'), isEmail('a@b'), isEmail('a b@c.jp')]).toEqual([true, false, false])
    expect([isProjectId('my-hospital-1'), isProjectId('My Hospital'), isProjectId('abc')]).toEqual([true, false, false])
  })
})
