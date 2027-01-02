import { describe, expect, it } from 'vitest'
import { check } from '../src/domain/check.ts'
import { findConflicts } from '../src/domain/conflicts.ts'
import { headcounts } from '../src/domain/staffing.ts'
import type { Cell, Plan, Problem } from '../src/domain/types.ts'
import { small } from './helpers.ts'

const CELLS: Record<string, Cell> = {
  日: { sectionId: 'a', night: false, after: false, onCall: null },
  当: { sectionId: 'a', night: true, after: false, onCall: null },
  明: { sectionId: null, night: false, after: true, onCall: null },
  休: { sectionId: null, night: false, after: false, onCall: null },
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

  it('月末の当直は、翌月の初日の明けまで連勤に数える', () => {
    expect(codes(p, plan('休休日日日日当', '休休休休休休休', '休休休休休休休'))).toContain('consecutive')
    expect(codes(p, plan('休休休日日日当', '休休休休休休休', '休休休休休休休'))).not.toContain('consecutive')
  })

  it('前月末の当直による初日の明けは違反にしないが、続けて働くと違反になる', () => {
    const q = small({ carry: { s0: { consecutive: 5, daysSinceNight: 1 } } }, 3)
    expect(codes(q, plan('明休日日休休休', '休休休休休休休', '休休休休休休休'))).not.toContain('consecutive')
    expect(codes(q, plan('明日休日休休休', '休休休休休休休', '休休休休休休休'))).toContain('consecutive')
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
    expect(edit((q) => { q.locks.push({ staffId: 's0', day: 6, sectionId: 'a', night: false, onCall: null }) })).toContain('lock')
  })

  it('動いている部門に責任者がいない日は、必須条件の違反になる', () => {
    const q = small({}, 3)
    const lead = (r: Plan) => check(q, r).filter((i) => i.code === 'lead-short').map((i) => i.day)
    q.staff[1]!.skills.a = q.staff[2]!.skills.a = 2
    expect(lead(ok)).toEqual([1, 5, 6])
    expect(check(q, ok).find((i) => i.code === 'lead-short')!.severity).toBe('error')
    q.sections[0]!.demand.weekday = { need: 0 } // 動いていない部門には要らない
    expect(lead(ok)).toEqual([])
  })
  it('週の途中で部門が変わると、その週の勤務日をすべて示す', () => {
    const q = small({}, 3), b = { ...CELLS.日!, sectionId: 'b' }
    q.sections.push({ ...q.sections[0]!, id: 'b', name: 'B' })
    q.staff[0]!.keepSection = true
    const rows = plan('休休休休休休休', '休休休休休休休', '休休休休休休休')
    rows[0] = [CELLS.日!, CELLS.休!, b, b, CELLS.休!, CELLS.休!, b] // 2027-02-01 は月曜
    const found = check(q, rows).filter((i) => i.code === 'section-switch')
    expect(found.map((i) => [i.staffIds, i.days])).toEqual([[['s0'], [0, 2, 3, 6]]])
  })
  it('部門・当直・オンコールの人数を日ごとに数え、見習いは数えない', () => {
    const q = small({}, 3)
    q.staff[2]!.skills.a = 1
    expect(headcounts(q, ok)).toEqual([
      { name: 'A', cells: ok[0]!.map((_, d) => [ok.slice(0, 2).filter((r) => r[d]!.sectionId === 'a').length, 2]) },
      { name: '当直', cells: ok[0]!.map((_, d) => [ok.filter((r) => r[d]!.night).length, 1]) },
    ])
  })

  it('責任者が1人も登録されていない部門は、1件にまとめて知らせる', () => {
    const q = small({}, 3)
    for (const s of q.staff) s.skills.a = 2
    const found = check(q, ok).filter((i) => i.code.startsWith('lead-'))
    expect(found).toMatchObject([{ code: 'lead-none', severity: 'error', day: null, sectionId: 'a' }])
  })

  it('人員不足と相性を警告する', () => {
    const q = small({ affinities: [{ a: 's0', b: 's1', strength: 'avoid' }] }, 3)
    const got = codes(q, plan('当明休休休休休', '当明休休休休休', '休休休休休休休'))
    for (const c of ['section-short', 'night-short', 'affinity-avoid', 'off-count'] as const) expect(got).toContain(c)
  })
})

describe('オンコールの検算', () => {
  const everyday = { weekday: 1, saturday: 1, sunday: 1, holiday: 1 }
  const make = (skipLevel: 2 | 3 | null) => {
    const p = small({ offTarget: 7, maxOffCut: 7 }, 3)
    p.sections[0]!.onCall = { need: everyday, skipLevel }
    p.sections[0]!.demand.weekday = { need: 0 }
    for (const s of p.staff.slice(1)) s.skills.a = 2
    return p
  }
  const night = plan('当明休休休休休', '休休休休休休休', '休休休休休休休') // s0 は責任者
  const shortDays = (p: Problem, q: Plan) => check(p, q).filter((i) => i.code === 'oncall-short').map((i) => i.day)

  it('当直者の習熟度に応じて、必要かどうかが変わる', () => {
    expect(shortDays(make(null), night)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(shortDays(make(3), night)).toEqual([1, 2, 3, 4, 5, 6])
    const p = make(3)
    p.staff[0]!.skills.a = 2
    expect(shortDays(p, night)).toContain(0)
    p.sections[0]!.onCall!.skipLevel = 2
    expect(shortDays(p, night)).not.toContain(0)
  })
  it('当直・明け・必須の休みの日と、見習いには付けられない', () => {
    const at = (staff: number, day: number, edit = (_: Problem) => {}) => {
      const p = make(null), q = structuredClone(night)
      q[staff]![day]!.onCall = 'a'
      edit(p)
      return check(p, q).filter((i) => i.severity === 'error').map((i) => i.code)
    }
    expect(at(1, 3)).toEqual([])
    expect(at(0, 0)).toContain('oncall-invalid')
    expect(at(0, 1)).toContain('oncall-invalid')
    expect(at(1, 3, (p) => { p.staff[1]!.skills.a = 1 })).toContain('oncall-invalid')
    expect(at(1, 3, (p) => { p.staff[1]!.canOnCall = false })).toContain('oncall-invalid')
    expect(at(1, 3, (p) => { p.requests.push({ staffId: 's1', day: 3, type: 'off' }) })).toContain('required-off')
  })
})

describe('夜の当番と希望の検算', () => {
  const found = (type: 'off' | 'offWish' | 'noNight', day: number, onCall = false) => {
    const p = small({ requests: [{ staffId: 's0', day, type }] }, 3)
    const q = structuredClone(plan(onCall ? '日日日休休休休' : '日日当明休休休', '休休休休休休休', '休休休休休休休'))
    if (onCall) q[0]![2] = { ...q[0]![2]!, onCall: 'a' }
    return check(p, q).filter((i) => ['before-off', 'no-night'].includes(i.code)).map((i) => [i.code, i.severity, i.day])
  }
  it.each(['off', 'offWish'] as const)('休み希望の前日の当直とオンコールは違反にする（%s）', (type) => {
    for (const onCall of [false, true]) {
      expect(found(type, 3, onCall)).toEqual([['before-off', 'error', 2]])
      expect(found(type, 4, onCall)).toEqual([])
      expect(found(type, 0, onCall)).toEqual([])
    }
  })
  it('翌月の初日が休み希望なら、末日の当直は違反にする', () => {
    const p = small({ nextOff: ['s0'] }, 3)
    const last = (s: string) => check(p, plan(s, '休休休休休休休', '休休休休休休休')).filter((i) => i.code === 'before-off').map((i) => i.day)
    expect(last('日日日休休休当')).toEqual([6])
    expect(last('日日日休休休日')).toEqual([])
  })
  it('免除を希望した日の当直とオンコールは警告する', () => {
    for (const onCall of [false, true]) {
      expect(found('noNight', 2, onCall)).toEqual([['no-night', 'warn', 2]])
      expect(found('noNight', 1, onCall)).toEqual([])
    }
  })
})

describe('矛盾の事前検出', () => {
  it.each<[string, Partial<Problem>, string]>([
    ['初日が明けの人の必須の休み', {
      carry: { s0: { consecutive: 1, daysSinceNight: 1 } }, requests: [{ staffId: 's0', day: 0, type: 'off' }],
    }, 'off-after-night'],
    ['勤務を固定した日の必須の休み', {
      locks: [{ staffId: 's0', day: 2, sectionId: 'a', night: false, onCall: null }], requests: [{ staffId: 's0', day: 2, type: 'off' }],
    }, 'off-locked'],
    ['固定した当直の翌日の勤務', {
      locks: [{ staffId: 's0', day: 1, sectionId: 'a', night: true, onCall: null }, { staffId: 's0', day: 2, sectionId: 'a', night: false, onCall: null }],
    }, 'lock-after-night'],
    ['日勤のない平日の当直', { locks: [{ staffId: 's0', day: 1, sectionId: null, night: true, onCall: null }] }, 'lock-night-day'],
    ['近すぎる当直', {
      locks: [{ staffId: 's0', day: 1, sectionId: 'a', night: true, onCall: null }, { staffId: 's0', day: 3, sectionId: 'a', night: true, onCall: null }],
    }, 'lock-night-gap'],
    ['設定から消した部門の固定', { locks: [{ staffId: 's0', day: 1, sectionId: 'gone', night: false, onCall: null }] }, 'lock-removed'],
    ['不要になったオンコールの固定', { locks: [{ staffId: 's0', day: 1, sectionId: null, night: false, onCall: 'a' }] }, 'lock-removed'],
    ['月末の当直で上限を超える固定', {
      locks: [2, 3, 4, 5, 6].map((day) => ({ staffId: 's0', day, sectionId: 'a', night: day === 6, onCall: null })),
    }, 'consecutive'],
    ['当直と同じ日のオンコール', { locks: [{ staffId: 's0', day: 1, sectionId: 'a', night: true, onCall: 'a' }] }, 'lock-oncall'],
  ])('%s', (_, over, code) => {
    expect(findConflicts(small(over)).map((c) => c.code)).toContain(code)
  })

  it('矛盾がなければ空を返す', () => expect(findConflicts(small())).toEqual([]))
})
