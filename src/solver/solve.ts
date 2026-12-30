import type { Highs } from 'highs'
import type { Plan, Problem } from '../domain/types.ts'
import { buildModel } from './model.ts'

export type Stage = 'shifts' | 'sections' | 'polish'
export interface Progress { seconds: number; stage: Stage; objective: number }

export interface SolveResult {
  /** optimal: 目標精度に到達 / time-limit: 時間内の最善案 / infeasible: 必ず守る条件が矛盾 */
  status: 'optimal' | 'time-limit' | 'infeasible'
  /** 条件が矛盾する場合や、時間内に案が見つからない場合は null */
  plan: Plan | null
  seconds: number
  objective: number
  /** 理論上の最善値。objective との差が改善の余地 */
  bound: number
  history: Progress[]
  size: { cols: number; rows: number }
}

export interface SolveOptions {
  timeLimit?: number
  seed?: number
  onProgress?: (p: Progress) => void
}

/** 理論上の最善値との差がこの値以下なら完了とする（「できれば休み」1件が20） */
const TOLERANCE = 20

/**
 * 3段階で解く。
 * 1. shifts: 部門の割り振りを小数のまま許し、当直と休みを決める
 * 2. sections: 当直と休みを固定し、部門を割り振る
 * 3. polish: 1 の理論値との差が大きい場合だけ、2 の案を出発点に全体を解き直す
 */
export function solve(highs: Highs, p: Problem, o: SolveOptions = {}): SolveResult {
  const { data, workCols, shiftCols, decode } = buildModel(p)
  const { modelStatus, callbackType, solutionStatus } = highs.constants
  const limit = o.timeLimit ?? 60
  const t0 = performance.now()
  const elapsed = () => (performance.now() - t0) / 1000
  const history: Progress[] = []

  const run = (stage: Stage, d: typeof data, seconds: number, start?: Float64Array) => {
    const model = highs.createModel(d)
    try {
      model.options.set({
        output_flag: false, time_limit: Math.max(seconds, 1), random_seed: o.seed ?? 0,
        mip_rel_gap: 0, mip_abs_gap: TOLERANCE / 2,
      })
      if (start) model.setSolution({ colValue: start })
      model.run({
        [callbackType.mipImprovingSolution](event) {
          const e = { seconds: elapsed(), stage, objective: event.data.objective_function_value ?? NaN }
          history.push(e)
          o.onProgress?.(e)
        },
      })
      const status = model.getModelStatus()
      if (status === modelStatus.infeasible) return { infeasible: true as const }
      if (status !== modelStatus.optimal && status !== modelStatus.timeLimit) {
        throw new Error(`Unexpected solver status: ${status}`)
      }
      const found = Number(model.info.get('primal_solution_status')) === solutionStatus.feasible
      return {
        infeasible: false as const,
        x: found ? model.getSolution().colValue : null,
        objective: found ? model.getObjectiveValue() : Infinity,
        bound: Number(model.info.get('mip_dual_bound')),
      }
    } finally {
      model.dispose()
    }
  }
  const done = (status: SolveResult['status'], x: Float64Array | null, objective: number, bound: number): SolveResult => ({
    status, plan: x && decode(x), seconds: elapsed(), objective, bound, history,
    size: { cols: data.numCols, rows: data.numRows },
  })

  const relaxed = Int32Array.from(data.integrality)
  for (const j of workCols) relaxed[j] = 0
  const shifts = run('shifts', { ...data, integrality: relaxed }, limit * 0.6)
  if (shifts.infeasible) return done('infeasible', null, NaN, NaN)

  let best: { x: Float64Array | null; objective: number } = { x: null, objective: Infinity }
  if (shifts.x) {
    const colLower = [...data.colLower], colUpper = [...data.colUpper]
    for (const j of shiftCols) colLower[j] = colUpper[j] = Math.round(shifts.x[j]!)
    const sections = run('sections', { ...data, colLower, colUpper }, limit * 0.2)
    if (!sections.infeasible && sections.x) best = { x: sections.x, objective: sections.objective }
  }
  let bound = shifts.bound
  if (best.objective - bound > TOLERANCE && limit - elapsed() > 1) {
    const polish = run('polish', data, limit - elapsed(), best.x ?? undefined)
    if (polish.infeasible) return done('infeasible', null, NaN, NaN)
    if (polish.x && polish.objective < best.objective) best = { x: polish.x, objective: polish.objective }
    bound = Math.max(bound, polish.bound)
  }
  return done(best.objective - bound <= TOLERANCE ? 'optimal' : 'time-limit', best.x, best.objective, bound)
}
