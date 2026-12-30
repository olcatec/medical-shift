import { onUnmounted, ref } from 'vue'
import type { Problem } from '../domain/types.ts'
import type { SolveResult } from '../solver/solve.ts'
import { startSolver } from './solver.ts'

/** 性能の低いPCでも案が出るよう、検証時の最長（約35秒）より十分長くとる */
const TIME_LIMIT = 180

/** 自動作成と、経過秒数の表示 */
export function useAutoSchedule() {
  const seconds = ref<number | null>(null)
  let cancel = () => {}
  onUnmounted(() => cancel())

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
