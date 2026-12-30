import { onUnmounted, ref } from 'vue'
import { plain } from '../data/plain.ts'
import type { Problem } from '../domain/types.ts'
import type { SolveResult } from '../solver/solve.ts'
import type { WorkerRequest, WorkerResponse } from '../solver/worker.ts'

/** 性能の低いPCでも案が出るよう、検証時の最長（約35秒）より十分長くとる */
const TIME_LIMIT = 180

/** 画面を止めずに自動作成する */
export function useAutoSchedule() {
  const seconds = ref<number | null>(null)
  let cancel = () => {}
  onUnmounted(() => cancel())

  /** 中止したときは null */
  function run(problem: Problem): Promise<SolveResult | null> {
    cancel()
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('../solver/worker.ts', import.meta.url), { type: 'module' })
      seconds.value = 0
      const started = Date.now()
      const timer = setInterval(() => { seconds.value = Math.floor((Date.now() - started) / 1000) }, 250)
      const finish = (f: () => void) => {
        clearInterval(timer)
        worker.terminate()
        seconds.value = null
        cancel = () => {}
        f()
      }
      cancel = () => finish(() => resolve(null))
      worker.onerror = (e) => finish(() => reject(new Error(e.message || '計算を始められませんでした')))
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'done') finish(() => resolve(data.result))
        if (data.type === 'error') finish(() => reject(new Error(data.message)))
      }
      const request: WorkerRequest = { problem: plain(problem), options: { timeLimit: TIME_LIMIT } }
      worker.postMessage(request)
    })
  }
  return { seconds, run, cancel: () => cancel() }
}
