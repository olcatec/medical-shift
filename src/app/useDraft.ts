import { computed, shallowRef, watch, type Ref } from 'vue'
import type { DraftDoc } from '../data/schema.ts'
import type { FacilityStore } from '../data/store.ts'
import type { Rows } from '../domain/build.ts'

/** 下書きの保存と、1つ前に戻す操作。ほかの人やAIが直した後は、その変更を消さないよう戻せなくする */
export function useDraft(store: FacilityStore, month: Ref<string>, draft: Readonly<Ref<DraftDoc | null | undefined>>) {
  /** before は保存する前の内容、after は保存した時刻 */
  const past = shallowRef<{ before: DraftDoc; after: number }[]>([])
  watch(month, () => { past.value = [] }, { flush: 'sync' })
  const last = computed(() => past.value.at(-1))
  const canUndo = computed(() => !!last.value && draft.value?.updatedAt.getTime() === last.value.after)

  async function write(rows: Rows, locks: DraftDoc['locks'], next: (now: Date) => typeof past.value) {
    const now = new Date(), kept = past.value, target = month.value
    past.value = next(now)
    try {
      await store.commit([{ type: 'set', collection: 'drafts', id: target, data: { rows, locks, updatedAt: now } }])
    } catch (e) {
      if (target === month.value) past.value = kept
      throw e
    }
  }
  const save = (rows: Rows, locks: DraftDoc['locks']) => write(rows, locks, (now) =>
    draft.value ? [...(canUndo.value ? past.value : []), { before: draft.value, after: now.getTime() }] : [])
  /** 戻した後は、その前の操作も続けて戻せる */
  const undo = () => {
    const { rows, locks } = last.value!.before
    return write(rows, locks, (now) => past.value.slice(0, -1).map((x, i, all) => (i === all.length - 1 ? { ...x, after: now.getTime() } : x)))
  }
  return { save, undo, canUndo }
}
