import loadHighs from 'highs'
import wasmUrl from '../../node_modules/highs/build/highs.wasm?url'
import type { Problem } from '../domain/types.ts'
import { solve, type Progress, type SolveOptions, type SolveResult } from './solve.ts'

export interface WorkerRequest { problem: Problem; options?: Omit<SolveOptions, 'onProgress'> }
export type WorkerResponse =
  | { type: 'progress'; progress: Progress }
  | { type: 'done'; result: SolveResult }
  | { type: 'error'; message: string }

const post = (m: WorkerResponse) => self.postMessage(m)

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const highs = await loadHighs({ locateFile: () => wasmUrl })
    const onProgress = (progress: Progress) => post({ type: 'progress', progress })
    post({ type: 'done', result: solve(highs, data.problem, { ...data.options, onProgress }) })
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
