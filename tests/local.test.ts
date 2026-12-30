import { describe, expect, it } from 'vitest'
import { openLocalStore, type Persistence } from '../src/data/local.ts'
import { storeContract } from './storeContract.ts'

const memory = (text: string | null = null) => {
  const p = { text, fail: false }
  const persistence: Persistence = {
    load: async () => p.text,
    save: async (t) => { if (p.fail) throw new Error('disk full'); p.text = t },
  }
  return { p, persistence }
}
const names = (s: Awaited<ReturnType<typeof openLocalStore>>) => new Promise<string[]>((resolve) => {
  const stop: () => void = s.watch('staff', (v) => { stop(); resolve(v.map((x) => x.name)) })
})
const write = (name: string) => [{
  type: 'set' as const, collection: 'staff' as const, id: name, data: { name, order: 0, active: true },
}]

describe('PC版の保存処理', () => {
  storeContract(() => openLocalStore(memory().persistence))

  it('開き直しても内容が残る', async () => {
    const { persistence } = memory()
    await (await openLocalStore(persistence)).commit(write('A'))
    expect(await names(await openLocalStore(persistence))).toEqual(['A'])
  })

  it('保存に失敗したら変更を反映せず、次の保存は続けられる', async () => {
    const { p, persistence } = memory()
    const s = await openLocalStore(persistence)
    p.fail = true
    await expect(s.commit(write('A'))).rejects.toThrow('disk full')
    p.fail = false
    await s.commit(write('B'))
    expect(await names(s)).toEqual(['B'])
  })

  it('同時に保存しても両方残る', async () => {
    const s = await openLocalStore(memory().persistence)
    await Promise.all([s.commit(write('A')), s.commit(write('B'))])
    expect(await names(s)).toEqual(['A', 'B'])
  })

  it('別形式や新しい版のファイルを、上書きせずに断る', async () => {
    await expect(openLocalStore(memory('{"a":1}').persistence)).rejects.toThrow('データファイルではありません')
    await expect(openLocalStore(memory('{"format":"medical-shift","version":99}').persistence)).rejects.toThrow('更新してください')
  })
})
