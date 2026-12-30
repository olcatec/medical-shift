// 使い方: node scripts/bench.ts <standard|separate|short|oncall> <乱数の種> [制限秒数]
import loadHighs from 'highs'
import { check } from '../src/domain/check.ts'
import { demoProblem } from '../src/demo/generate.ts'
import { solve } from '../src/solver/solve.ts'

const [name = 'standard', seed = '1', limit = '55'] = process.argv.slice(2)
const options = { standard: {}, separate: { includesDay: false }, short: { dialysis: 9 }, oncall: { onCall: true } }[name]
if (!options) throw new Error(`Unknown scenario: ${name}`)
const problem = demoProblem({ ...options, seed: Number(seed) })
const r = solve(await loadHighs(), problem, { timeLimit: Number(limit) })
const count: Record<string, number> = {}
for (const i of r.plan ? check(problem, r.plan) : []) {
  const key = `${i.severity}:${i.code}`
  count[key] = (count[key] ?? 0) + Math.abs(i.amount)
}
const calls = r.plan?.flat().filter((c) => c.onCall).length
const stage = (s: string) => r.history.filter((h) => h.stage === s).at(-1)?.seconds.toFixed(1) ?? '-'
console.log(JSON.stringify({
  name, seed, status: r.status, sec: +r.seconds.toFixed(1), obj: +r.objective.toFixed(1), bound: +r.bound.toFixed(1),
  shifts: stage('shifts'), sections: stage('sections'), polish: stage('polish'), calls, count,
}))
