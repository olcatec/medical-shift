import { nextTick, shallowReactive, watch, type Ref } from 'vue'
import { describeError } from './useTask.ts'

/**
 * 続けて素早く操作できるよう、保存を待たずに画面へ反映する。
 * 保存中の項目は、途中で届いた1つ前の内容で上書きしない。
 */
export function useOptimistic<T>(saved: () => Record<string, T>, error: Ref<string>) {
  const values = shallowReactive<Record<string, T>>({})
  const pending = new Map<string, number>()
  const sync = () => {
    const now = saved()
    for (const id of new Set([...Object.keys(values), ...Object.keys(now)])) {
      if (pending.get(id)) continue
      if (id in now) values[id] = now[id]!
      else delete values[id]
    }
  }
  watch(saved, sync, { immediate: true })

  async function save(id: string, value: T, commit: () => Promise<unknown>) {
    values[id] = value
    pending.set(id, (pending.get(id) ?? 0) + 1)
    error.value = ''
    try {
      await commit()
    } catch (e) {
      error.value = describeError(e)
    }
    await nextTick() // 保存された内容が画面の部品に届くのを待つ
    pending.set(id, pending.get(id)! - 1)
    sync()
  }
  return { values, save }
}
