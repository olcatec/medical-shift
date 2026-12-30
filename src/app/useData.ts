import { onUnmounted, ref, shallowRef, toValue, watch, type MaybeRefOrGetter, type ShallowRef } from 'vue'
import type { CollectionName, Collections, WithId } from '../data/schema.ts'
import { session } from './session.ts'
import { describeError } from './useTask.ts'

/** 病院のデータを監視する。値は、読み込み中は undefined になる */
export function useData() {
  const { store } = session.current!
  const loadError = ref('')
  const fail = (e: Error) => { loadError.value = describeError(e) }

  function follow<T>(source: ShallowRef<T | undefined>, start: () => () => void, key: () => unknown) {
    let stop = () => {}
    watch(key, () => { stop(); source.value = undefined; stop = start() }, { immediate: true })
    onUnmounted(() => stop())
    return source
  }
  return {
    store, loadError,
    collection<K extends CollectionName>(name: K, filter?: MaybeRefOrGetter<Partial<Collections[K]>>) {
      const value = shallowRef<WithId<Collections[K]>[]>()
      return follow(value, () => store.watch(name, (v) => { value.value = v }, fail, toValue(filter)),
        () => JSON.stringify(toValue(filter)))
    },
    document<K extends CollectionName>(name: K, id: MaybeRefOrGetter<string>) {
      const value = shallowRef<WithId<Collections[K]> | null>()
      return follow(value, () => store.watchDoc(name, toValue(id), (v) => { value.value = v }, fail), () => toValue(id))
    },
  }
}
export const byOrder = <T extends { active: boolean; order: number; id: string }>(a: T, b: T) =>
  Number(b.active) - Number(a.active) || a.order - b.order || a.id.localeCompare(b.id)
