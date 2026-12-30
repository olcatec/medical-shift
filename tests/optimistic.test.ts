import { describe, expect, it } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
import { useOptimistic } from '../src/app/useOptimistic.ts'

/** 保存の完了を手動で進められる保存先 */
function setup() {
  const saved = shallowRef<Record<string, number>>({ a: 0 })
  const error = ref('')
  const { values, save } = useOptimistic(() => saved.value, error)
  const jobs: ((ok?: boolean) => Promise<void>)[] = []
  const put = (id: string, v: number) => save(id, v, () => new Promise<void>((resolve, reject) => {
    jobs.push(async (ok = true) => {
      if (ok) { saved.value = { ...saved.value, [id]: v }; resolve() } else reject(new Error('失敗'))
      for (let i = 0; i < 5; i++) await nextTick()
    })
  }))
  return { saved, error, values, put, jobs }
}

describe('保存を待たない表示', () => {
  it('1つ前の保存が後から届いても、新しい入力を保つ', async () => {
    const { values, put, jobs } = setup()
    void put('a', 1); void put('a', 2)
    await jobs[0]!()
    expect(values.a).toBe(2)
    await jobs[1]!()
    expect(values.a).toBe(2)
  })
  it('失敗したら、保存されている内容へ戻して知らせる', async () => {
    const { values, put, jobs, error } = setup()
    void put('a', 1); void put('b', 5)
    await jobs[0]!(false)
    await jobs[1]!(false)
    expect({ ...values }).toEqual({ a: 0 })
    expect(error.value).toBe('失敗')
  })
  it('保存中でない項目は、ほかの人の変更を取り込む', async () => {
    const { saved, values, put, jobs } = setup()
    void put('a', 1)
    saved.value = { a: 9, b: 3 }
    await nextTick()
    expect({ ...values }).toEqual({ a: 1, b: 3 })
    await jobs[0]!()
    expect(values.a).toBe(1)
  })
})
