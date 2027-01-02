import { onUnmounted, ref } from 'vue'

/** 画面の幅などの条件に合うか。幅が変わると追いかける */
export function useMedia(query: string) {
  const q = matchMedia(query), on = ref(q.matches)
  const update = () => { on.value = q.matches }
  q.addEventListener('change', update)
  onUnmounted(() => q.removeEventListener('change', update))
  return on
}
/** スマホの幅。下のタブが出る条件と同じ */
export const useNarrow = () => useMedia('(max-width: 767.98px)')
