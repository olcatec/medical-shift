import loadHighs, { type Highs } from 'highs'
import { beforeAll, describe, expect, it } from 'vitest'
import { check, isOff } from '../src/domain/check.ts'
import { findConflicts } from '../src/domain/conflicts.ts'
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
    const ids = [1, 2, 3, 4, 5]
    const p = small({ requests: ids.map((i) => ({ staffId: `s${i}`, day: 3, type: 'off' as const })) })
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    for (const i of ids) expect(isOff(plan![i]![3]!)).toBe(true)
    expect(codes(p, plan!)).toContain('section-short')
  })

  it('見習いは、責任者と同じ日にだけ置く', () => {
    const p = small()
    p.staff[5]!.skills.a = 1
    p.staff[5]!.canNight = false
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    const days = plan![5]!.flatMap((c, d) => (c.sectionId ? [d] : []))
    expect(days.length).toBeGreaterThan(0)
    for (const d of days) expect([0, 1, 2].some((i) => plan![i]![d]!.sectionId === 'a')).toBe(true)
  })

  it('人手が足りなくても、動いている部門すべてに毎日責任者を置く', () => {
    const p = small({ offTarget: 3 }, 8)
    p.night.need = 0
    p.sections.push({ ...structuredClone(p.sections[0]!), id: 'b', name: 'B' })
    p.sections[0]!.demand.weekday = { need: 5 }
    p.staff.forEach((s, i) => { s.skills = i < 2 ? { a: 3, b: 2 } : i < 4 ? { a: 2, b: 3 } : { a: 2, b: 2 } })
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(codes(p, plan!)).toContain('section-short')
  })

  it('責任者がどうしても足りない日は、案を作ったうえで違反として知らせる', () => {
    const p = small({ requests: [0, 1, 2].map((i) => ({ staffId: `s${i}`, day: 3, type: 'off' as const })) })
    const { plan } = run(p)
    expect(errors(p, plan!).map((i) => [i.code, i.day])).toEqual([['lead-short', 3]])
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

    p.sections[0]!.demand.weekday = { need: 4 } // 延べ28人日 → 合計10日の公休を減らす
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

  it('公休を減らす日数の上限を超えるより、人員不足として残す', () => {
    const p = small({ offTarget: 4, maxOffCut: 1 })
    p.night.need = 0
    p.sections[0]!.demand.weekday = { need: 4 }
    const { plan } = run(p)
    expect(Math.min(...plan!.map((r) => r.filter(isOff).length))).toBe(3)
    expect(codes(p, plan!)).toContain('section-short')
    expect(codes(p, plan!)).not.toContain('off-cut-over')
  })

  it('対応できる当直者がいる夜は、オンコールを置かない', () => {
    const p = small({}, 8)
    p.sections[0]!.onCall = { need: { weekday: 1, saturday: 1, sunday: 1, holiday: 1 }, skipLevel: 2 }
    const calls = (q: Problem) => {
      const { plan } = run(q)
      expect(errors(q, plan!)).toEqual([])
      expect(codes(q, plan!)).not.toContain('oncall-short')
      return plan!.map((r) => r.filter((c) => c.onCall).length)
    }
    expect(calls(p).reduce((a, b) => a + b)).toBe(0)
    p.sections[0]!.onCall.skipLevel = null
    const always = calls(p)
    expect(always.reduce((a, b) => a + b)).toBe(7)
    expect(Math.max(...always)).toBeLessThanOrEqual(1)
  })

  it('当直者を工夫して、必要なオンコールを減らす', () => {
    // 当直に入れるのは、部門bを担当できる人とできない人が半々。1名ずつの当直で、できる人を優先すると減らせる
    const p = small({ offTarget: 2 }, 8)
    p.night.minGap = 2
    p.sections.push({ id: 'b', name: 'B', demand: Object.fromEntries(['weekday', 'saturday', 'sunday', 'holiday'].map((k) => [k, { need: 0 }])) as never,
      onCall: { need: { weekday: 1, saturday: 1, sunday: 1, holiday: 1 }, skipLevel: 2 } })
    p.staff.forEach((s, i) => { s.skills.b = i % 2 ? 2 : 0 })
    const { plan } = run(p)
    expect(codes(p, plan!)).not.toContain('oncall-short')
    expect(plan!.flat().filter((c) => c.onCall).length).toBeLessThan(4)
  })

  const everyday = { weekday: 1, saturday: 1, sunday: 1, holiday: 1 }
  it.each(['off', 'offWish'] as const)('休み希望の前日には、不足しても当直とオンコールを入れない（%s）', (type) => {
    const p = small({}, 8)
    p.sections[0]!.onCall = { need: everyday, skipLevel: null }
    p.requests = p.staff.map((s) => ({ staffId: s.id, day: 3, type }))
    if (type === 'off') p.requests = p.requests.slice(0, 7) // 残る1人は、当直とオンコールを兼ねられない
    const { plan } = run(p)
    expect(codes(p, plan!)).not.toContain('before-off')
    const duty = plan!.filter((r) => r[2]!.night || r[2]!.onCall).length
    expect(duty).toBe(type === 'off' ? 1 : 0)
  })
  it('翌月の初日が休み希望の人は、末日の当直とオンコールに入れない', () => {
    const p = small({}, 8)
    p.sections[0]!.onCall = { need: everyday, skipLevel: null }
    p.nextOff = p.staff.map((s) => s.id).slice(0, 6)
    const { plan } = run(p)
    expect(codes(p, plan!)).not.toContain('before-off')
    expect(plan!.map((r) => r[6]!.night || !!r[6]!.onCall)).toEqual([false, false, false, false, false, false, true, true])
  })

  it('免除を希望した日は、ほかに入れる人がいれば当直とオンコールを入れない', () => {
    const p = small({}, 8)
    p.sections[0]!.onCall = { need: everyday, skipLevel: null }
    p.requests = [0, 1, 2, 3].flatMap((i) => p.days.map((_, day) => ({ staffId: `s${i}`, day, type: 'noNight' as const })))
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    for (const c of ['no-night', 'night-short', 'oncall-short']) expect(codes(p, plan!)).not.toContain(c)

    // 全員が免除を希望した日は、必要人数を優先して知らせる
    p.requests = p.staff.map((s) => ({ staffId: s.id, day: 3, type: 'noNight' as const }))
    const all = codes(p, run(p).plan!)
    expect(all.filter((c) => c === 'no-night')).toHaveLength(2)
    for (const c of ['night-short', 'oncall-short']) expect(all).not.toContain(c)
  })

  it('固定したセルと前月からの引き継ぎを守る', () => {
    const p = small({
      locks: [{ staffId: 's2', day: 2, sectionId: 'a', night: true, onCall: null }],
      carry: { s1: { consecutive: 4, daysSinceNight: 1 }, s3: { consecutive: 5, daysSinceNight: null } },
    })
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(plan![2]![2]).toMatchObject({ sectionId: 'a', night: true })
    expect(plan![1]![0]!.after).toBe(true)
    expect(isOff(plan![3]![0]!)).toBe(true)
  })

  it('月末の当直は、翌月の初日の明けまで連勤に数える', () => {
    // 最終日の当直を固定する。上限5日なので、最終日までの連勤は4日以内になる
    const p = small({ offTarget: 1, locks: [{ staffId: 's2', day: 6, sectionId: 'a', night: true, onCall: null }] })
    p.sections[0]!.demand.weekday = { need: 5 }
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(plan![2]!.slice(2).some(isOff)).toBe(true)
  })

  it('前月末の当直で上限を超えていても、次の日を休みにして作成できる', () => {
    const p = small({ carry: { s1: { consecutive: 5, daysSinceNight: 1 } } })
    expect(findConflicts(p)).toEqual([])
    const { plan } = run(p)
    expect(errors(p, plan!)).toEqual([])
    expect(plan![1]![0]!.after).toBe(true)
    expect(isOff(plan![1]![1]!)).toBe(true)
  })

  it('必須条件が矛盾したら案を返さない', () => {
    const p = small({
      locks: [{ staffId: 's2', day: 2, sectionId: 'a', night: false, onCall: null }],
      requests: [{ staffId: 's2', day: 2, type: 'off' }],
    })
    expect(run(p)).toMatchObject({ status: 'infeasible', plan: null })
  })
})
