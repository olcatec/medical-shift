import loadHighs, { type Highs } from 'highs'
import { beforeAll, describe, expect, it } from 'vitest'
import { check, isOff } from '../src/domain/check.ts'
import type { Plan, Problem } from '../src/domain/types.ts'
import { solve } from '../src/solver/solve.ts'
import { small } from './helpers.ts'

let highs: Highs
beforeAll(async () => { highs = await loadHighs() })

const run = (p: Problem) => solve(highs, p, { timeLimit: 20 })
const errors = (p: Problem, plan: Plan) => check(p, plan).filter((i) => i.severity === 'error')
const codes = (p: Problem, plan: Plan) => check(p, plan).map((i) => i.code)

describe('自動作成', () => {
  it.each([true, false])('必須条件を守り、当直を埋める（当直日の日勤: %s）', (includesDay) => {
    const p = small()
    p.night.includesDay = includesDay
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(codes(p, plan!)).not.toContain('night-short')
  })

  it('必須の休みを、人数不足になっても守る', () => {
    const ids = [0, 1, 2, 3, 4]
    const p = small({ requests: ids.map((i) => ({ staffId: `s${i}`, day: 3, type: 'off' as const })) })
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    for (const i of ids) expect(isOff(plan![i]![3]!)).toBe(true)
    expect(codes(p, plan!)).toContain('section-short')
  })

  it('研修中の人は、リーダーと同じ日にだけ置く', () => {
    const p = small()
    p.staff[5]!.skills.a = 1
    p.staff[5]!.canNight = false
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    const days = plan![5]!.flatMap((c, d) => (c.sectionId ? [d] : []))
    expect(days.length).toBeGreaterThan(0)
    for (const d of days) expect(plan![0]![d]!.sectionId).toBe('a')
  })

  it.each(['strong', 'avoid'] as const)('相性設定のある2人を、避けられるなら同じ夜にしない（%s）', (strength) => {
    const p = small({ affinities: [{ a: 's0', b: 's1', strength }] }, 10)
    p.night.need = 2
    const { plan } = run(p)
    expect(codes(p, plan!).filter((c) => c.startsWith('affinity'))).toEqual([])
  })

  it('相性より当直の人数を優先し、避けられないときは警告する', () => {
    const p = small({ affinities: [{ a: 's0', b: 's1', strength: 'strong' }], offTarget: 0 })
    p.days = p.days.slice(0, 1)
    p.night.need = 2
    p.staff.forEach((s, i) => { s.canNight = i < 2 })
    const { plan } = run(p)
    expect(codes(p, plan!)).toContain('affinity-strong')
    expect(codes(p, plan!)).not.toContain('night-short')
  })

  it('人手不足のときは公休を減らして必要人数を満たし、減らす日数を偏らせない', () => {
    const p = small({ offTarget: 4 })
    p.night.need = 0
    const { plan } = run(p) // 必要な延べ14人日に対して、公休を守ると延べ18人日 → 不足なし
    expect(codes(p, plan!)).not.toContain('off-count')

    p.sections[0]!.demand.weekday = { need: 4, leaders: 0 } // 延べ28人日 → 合計10日の公休を減らす
    const tight = run(p).plan!
    expect(errors(p, tight)).toEqual([])
    expect(codes(p, tight)).not.toContain('section-short')
    const offs = tight.map((r) => r.filter(isOff).length)
    expect(Math.max(...offs) - Math.min(...offs)).toBeLessThanOrEqual(1)
  })

  it('部門の継続を設定した人は、同じ週に同じ部門を担当する', () => {
    const p = small({ offTarget: 2 })
    p.night.need = 0
    p.sections.push({ ...structuredClone(p.sections[0]!), id: 'b', name: 'B' })
    for (const s of p.staff) { s.skills.b = 2; s.keepSection = true }
    const { plan } = run(p)
    expect(codes(p, plan!)).not.toContain('section-short')
    expect(codes(p, plan!)).not.toContain('section-switch')
  })

  it('固定したセルと前月からの引き継ぎを守る', () => {
    const p = small({
      locks: [{ staffId: 's2', day: 2, sectionId: 'a', night: true }],
      carry: { s1: { consecutive: 4, daysSinceNight: 1 }, s3: { consecutive: 5, daysSinceNight: null } },
    })
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(plan![2]![2]).toMatchObject({ sectionId: 'a', night: true })
    expect(plan![1]![0]!.after).toBe(true)
    expect(isOff(plan![3]![0]!)).toBe(true)
  })

  it('必須条件が矛盾したら案を返さない', () => {
    const p = small({
      locks: [{ staffId: 's2', day: 2, sectionId: 'a', night: false }],
      requests: [{ staffId: 's2', day: 2, type: 'off' }],
    })
    expect(run(p)).toMatchObject({ status: 'infeasible', plan: null })
  })
})
