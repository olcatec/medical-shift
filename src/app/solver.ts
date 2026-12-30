import { plain } from '../data/plain.ts'
import type { Problem } from '../domain/types.ts'
import type { SolveResult } from '../solver/solve.ts'
import type { WorkerRequest, WorkerResponse } from '../solver/worker.ts'

/** 画面を止めずに計算する。stop を呼ぶと中止し、結果は null になる */
export function startSolver(problem: Problem, timeLimit: number): { result: Promise<SolveResult | null>; stop: () => void } {
  let stop = () => {}
  const result = new Promise<SolveResult | null>((resolve, reject) => {
    const worker = new Worker(new URL('../solver/worker.ts', import.meta.url), { type: 'module' })
    const finish = (f: () => void) => { worker.terminate(); f() }
    stop = () => finish(() => resolve(null))
    worker.onerror = (e) => finish(() => reject(new Error(e.message || '計算を始められませんでした')))
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.type === 'done') finish(() => resolve(data.result))
      if (data.type === 'error') finish(() => reject(new Error(data.message)))
    }
    const request: WorkerRequest = { problem: plain(problem), options: { timeLimit } }
    worker.postMessage(request)
  })
  return { result, stop: () => stop() }
}
