import { describe, expect, it } from 'vitest'
import { inspect, isEmail, isProjectId, registerFacility } from '../../scripts/lib/bootstrap.ts'

const HOST = 'http://127.0.0.1:18180'
const target = (projectId: string) => ({ projectId, token: 'owner', host: HOST })
const put = (projectId: string, path: string) => fetch(`${HOST}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
  method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: {} }) })

describe('導入コマンド', () => {
  it('空のプロジェクトに登録すると、導入済みと判定する', async () => {
    const t = target(`demo-setup-${Date.now()}`)
    expect(await inspect(t)).toBe('empty')
    expect(await registerFacility(t, '病院', 'a@example.com')).toMatch(/^[A-Za-z0-9]{20}$/)
    expect(await inspect(t)).toBe('installed')
  })
  it('別のアプリのデータがあれば、上書きしないよう区別する', async () => {
    const t = target(`demo-foreign-${Date.now()}`)
    await put(t.projectId, 'orders/1')
    expect(await inspect(t)).toBe('foreign')
    await put(t.projectId, 'facilities/1')
    expect(await inspect(t)).toBe('foreign')
  })
  it('入力の形式を確かめる', () => {
    expect([isEmail('a@b.jp'), isEmail('a@b'), isEmail('a b@c.jp')]).toEqual([true, false, false])
    expect([isProjectId('my-hospital-1'), isProjectId('My Hospital'), isProjectId('abc')]).toEqual([true, false, false])
  })
})
