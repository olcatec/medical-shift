import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitForAccess } from '../scripts/lib/bootstrap.ts'

const answer = (...status: number[]) => {
  const mock = vi.fn(async () => new Response('', { status: status.length > 1 ? status.shift() : status[0] }))
  vi.stubGlobal('fetch', mock)
  return mock
}
const target = { projectId: 'my-hospital', token: 't' }
afterEach(() => vi.unstubAllGlobals())

describe('作成直後のプロジェクトの権限待ち', () => {
  it('すぐ使えるなら、待たずに進む', async () => {
    const onWait = vi.fn()
    answer(200)
    expect(await waitForAccess(target, onWait, 0)).toBe(true)
    expect(onWait).not.toHaveBeenCalled()
  })
  it('403の間は待ち、案内は一度だけ出す', async () => {
    const onWait = vi.fn()
    const mock = answer(403, 403, 503, 200)
    expect(await waitForAccess(target, onWait, 0)).toBe(true)
    expect(mock).toHaveBeenCalledTimes(4)
    expect(onWait).toHaveBeenCalledTimes(1)
  })
  it('反映されなければ、決めた回数で諦める', async () => {
    const mock = answer(403)
    expect(await waitForAccess(target, () => {}, 0, 3)).toBe(false)
    expect(mock).toHaveBeenCalledTimes(3)
  })
  it('待っても直らないエラーは、すぐ知らせる', async () => {
    answer(401)
    await expect(waitForAccess(target, () => {}, 0)).rejects.toThrow('401')
  })
})
