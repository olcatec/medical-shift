import { onUnmounted, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { Problem } from '../domain/types.ts'
import type { SolveResult } from '../solver/solve.ts'
import { desktop } from './desktop.ts'
import { startSolver } from './solver.ts'

/** 性能の低いPCでも案が出るよう、検証時の最長（約35秒）より十分長くとる */
const TIME_LIMIT = 180

/** 自動作成と、経過秒数の表示 */
export function useAutoSchedule() {
  const seconds = ref<number | null>(null)
  let cancel = () => {}
  const confirmLeave = () => seconds.value === null || confirm('自動作成を中止して移動しますか？')
  onBeforeRouteLeave(confirmLeave)
  onBeforeRouteUpdate(confirmLeave)
  // PC版では、止めると理由を出せないまま閉じられなくなる
  const onUnload = (e: Event) => { if (seconds.value !== null && !desktop) e.preventDefault() }
  addEventListener('beforeunload', onUnload)
  onUnmounted(() => { removeEventListener('beforeunload', onUnload); cancel() })

  /** 中止したときは null */
  async function run(problem: Problem): Promise<SolveResult | null> {
    cancel()
    const { result, stop } = startSolver(problem, TIME_LIMIT)
    cancel = stop
    seconds.value = 0
    const started = Date.now()
    const timer = setInterval(() => { seconds.value = Math.floor((Date.now() - started) / 1000) }, 250)
    try {
      return await result
    } finally {
      clearInterval(timer)
      if (cancel === stop) { seconds.value = null; cancel = () => {} }
    }
  }
  return { seconds, run, cancel: () => cancel() }
}
