import { describe, expect, it } from 'vitest'
import { check } from '../src/domain/check.ts'
import { findConflicts } from '../src/domain/conflicts.ts'
import type { Cell, Plan, Problem } from '../src/domain/types.ts'
import { small } from './helpers.ts'

const CELLS: Record<string, Cell> = {
  日: { sectionId: 'a', night: false, after: false },
  当: { sectionId: 'a', night: true, after: false },
  明: { sectionId: null, night: false, after: true },
  休: { sectionId: null, night: false, after: false },
}
const plan = (...rows: string[]): Plan => rows.map((r) => [...r].map((c) => CELLS[c]!))
const codes = (p: Problem, q: Plan) => new Set(check(p, q).map((i) => i.code))

describe('検算', () => {
  const p = small({ offTarget: 2 }, 3)
  const ok = plan('当明日日当明休', '日当明日日休当', '休日当明日日日')

  it('連勤・当直明け・間隔の違反を検出する', () => {
    expect(codes(p, plan('日日日日日日休', '休休休休休休休', '休休休休休休休'))).toContain('consecutive')
    expect(codes(p, plan('当日休休休休休', '休休休休休休休', '休休休休休休休'))).toContain('after-night')
    expect(codes(p, plan('当明当明休休休', '休休休休休休休', '休休休休休休休'))).toContain('night-gap')
  })

  it('問題のない案では必須条件の違反を出さない', () => {
    expect(check(small({ maxConsecutive: 6 }, 3), ok).filter((i) => i.severity === 'error')).toEqual([])
  })

  it('習熟度・当直可否・必須の休み・固定の違反を検出する', () => {
    const edit = (f: (q: Problem) => void) => { const q = structuredClone(p); f(q); return codes(q, ok) }
    expect(edit((q) => { q.staff[1]!.skills.a = 0 })).toContain('unskilled')
    expect(edit((q) => { for (const s of q.staff) s.skills.a = 1 })).toContain('trainee-alone')
    expect(edit((q) => { q.staff[0]!.canNight = false })).toContain('night-ineligible')
    expect(edit((q) => { q.requests.push({ staffId: 's0', day: 0, type: 'off' }) })).toContain('required-off')
    expect(edit((q) => { q.locks.push({ staffId: 's0', day: 6, sectionId: 'a', night: false }) })).toContain('lock')
  })

  it('人員不足と相性を警告する', () => {
    const q = small({ affinities: [{ a: 's0', b: 's1', strength: 'avoid' }] }, 3)
    const got = codes(q, plan('当明休休休休休', '当明休休休休休', '休休休休休休休'))
    for (const c of ['section-short', 'night-short', 'affinity-avoid', 'off-count'] as const) expect(got).toContain(c)
  })
})

describe('矛盾の事前検出', () => {
  it.each<[string, Partial<Problem>, string]>([
    ['初日が明けの人の必須の休み', {
      carry: { s0: { consecutive: 1, daysSinceNight: 1 } }, requests: [{ staffId: 's0', day: 0, type: 'off' }],
    }, 'off-after-night'],
    ['勤務を固定した日の必須の休み', {
      locks: [{ staffId: 's0', day: 2, sectionId: 'a', night: false }], requests: [{ staffId: 's0', day: 2, type: 'off' }],
    }, 'off-locked'],
    ['固定した当直の翌日の勤務', {
      locks: [{ staffId: 's0', day: 1, sectionId: 'a', night: true }, { staffId: 's0', day: 2, sectionId: 'a', night: false }],
    }, 'lock-after-night'],
  ])('%s', (_, over, code) => {
    expect(findConflicts(small(over)).map((c) => c.code)).toContain(code)
  })

  it('矛盾がなければ空を返す', () => expect(findConflicts(small())).toEqual([]))
})
