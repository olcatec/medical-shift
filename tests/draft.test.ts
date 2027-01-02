import { describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import { useDraft } from '../src/app/useDraft.ts'
import type { DraftDoc } from '../src/data/schema.ts'
import type { FacilityStore } from '../src/data/store.ts'
import { emptyCell } from '../src/domain/build.ts'

const rows = (sectionId: string) => ({ s: [{ ...emptyCell(), sectionId }] })
function setup() {
  let now = Date.UTC(2027, 0, 1), broken = false
  vi.useFakeTimers({ toFake: ['Date'] })
  const month = ref('2027-02'), draft = shallowRef<DraftDoc | null>(null)
  const put = (data: DraftDoc) => { vi.setSystemTime(now += 1000); draft.value = data }
  const store = { commit: async ([w]: { data: DraftDoc }[]) => { if (broken) throw new Error('保存できません'); put(w!.data) } } as unknown as FacilityStore
  return { month, draft, put, fail: (v: boolean) => { broken = v }, ...useDraft(store, month, draft), at: () => draft.value?.rows.s![0]!.sectionId }
}

describe('下書きを1つ戻す', () => {
  it('最初の作成は戻せず、その後の変更は新しい順に1つずつ戻る', async () => {
    const d = setup()
    await d.save(rows('a'), {})
    expect(d.canUndo.value).toBe(false)
    await d.save(rows('b'), { s: [0] })
    await d.save(rows('c'), {})
    await d.undo()
    expect([d.at(), d.draft.value!.locks, d.canUndo.value]).toEqual(['b', { s: [0] }, true])
    await d.undo()
    expect([d.at(), d.draft.value!.locks, d.canUndo.value]).toEqual(['a', {}, false])
  })
  it('ほかの人やAIが直した後は、戻せない。次の自分の変更からまた戻せる', async () => {
    const d = setup()
    await d.save(rows('a'), {})
    await d.save(rows('b'), {})
    d.put({ rows: rows('x'), locks: {}, updatedAt: new Date() })
    expect(d.canUndo.value).toBe(false)
    await d.save(rows('c'), {})
    await d.undo()
    expect([d.at(), d.canUndo.value]).toEqual(['x', false])
  })
  it('月を変えると空になり、保存に失敗したときは前のまま残る', async () => {
    const d = setup()
    await d.save(rows('a'), {})
    await d.save(rows('b'), {})
    d.fail(true)
    await expect(d.save(rows('c'), {})).rejects.toThrow()
    await expect(d.undo()).rejects.toThrow()
    d.fail(false)
    expect([d.at(), d.canUndo.value]).toEqual(['b', true])
    d.month.value = '2027-03'
    expect(d.canUndo.value).toBe(false)
  })
})
