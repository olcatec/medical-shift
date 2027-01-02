import loadHighs from 'highs'
import { describe, expect, it } from 'vitest'
import { buildProblem, carryFrom, normalizeRow, planOf, rowsOf, type Source } from '../src/domain/build.ts'
import { check } from '../src/domain/check.ts'
import { cellLabel, describeIssue, groupIssues, issueKinds, shortNames, toCsv } from '../src/domain/label.ts'
import { applyPreset, defaultSettings } from '../src/domain/setup.ts'
import type { Cell } from '../src/domain/types.ts'
import { solve } from '../src/solver/solve.ts'

const rest: Cell = { sectionId: null, night: false, after: false, onCall: null }
const day: Cell = { ...rest, sectionId: 'dialysis' }
const night: Cell = { ...day, night: true }
const after: Cell = { ...rest, after: true }

function source(over: Partial<Source> = {}): Source {
  const staff = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, order: i, active: true }))
  const settings = applyPreset(defaultSettings(), 'general')
  return {
    month: '2027-02', staff, settings, affinities: [], period: null, requests: [], previous: null, rows: {}, locks: {},
    skills: staff.map((s) => ({ id: s.id, canNight: true, canOnCall: true, keepSection: false,
      levels: Object.fromEntries(settings.sections.map((k) => [k.id, 3])) })),
    ...over,
  }
}

describe('保存データからの組み立て', () => {
  it('前月から連勤と当直を引き継ぐ', () => {
    expect(carryFrom(undefined)).toEqual({ consecutive: 0, daysSinceNight: null })
    expect(carryFrom([rest, day, day])).toEqual({ consecutive: 2, daysSinceNight: null })
    expect(carryFrom([day, rest, day, night])).toEqual({ consecutive: 2, daysSinceNight: 1 })
    expect(carryFrom([night, after, { ...rest, onCall: 'or' }])).toEqual({ consecutive: 0, daysSinceNight: 3 })
  })
  it('当直を付け外しすると、翌日の明けも変わる', () => {
    expect(normalizeRow([night, day, day], 3, false)).toEqual([night, after, day])
    expect(normalizeRow([day, after, day], 3, false)).toEqual([day, rest, day])
    expect(normalizeRow([night, day], 3, true)).toEqual([after, day, rest])
  })
  it('翌月の初日に休みを希望した人を渡す', () => {
    const of = (staffId: string, days: Record<string, 'off' | 'offWish' | 'noNight'>) => ({ month: '2027-03', staffId, days })
    expect(buildProblem(source({ nextRequests: [of('s1', { 1: 'off' }), of('s2', { 1: 'offWish' }), of('s3', { 1: 'noNight' }), of('s4', { 2: 'off' }), of('gone', { 1: 'off' })] })).nextOff).toEqual(['s1', 's2'])
  })
  it('休止中の人、範囲外の希望、明けの日の固定を除く', () => {
    const s = source({
      requests: [{ month: '2027-02', staffId: 's1', days: { 3: 'off', 30: 'off' } }, { month: '2027-02', staffId: 's0', days: { 1: 'off' } }],
      affinities: [{ a: 's0', b: 's1', strength: 'strong' }, { a: 's1', b: 's2', strength: 'avoid' }],
      rows: { s1: [night, after, day] }, locks: { s1: [0, 1, 2] },
    })
    s.staff[0]!.active = false
    const p = buildProblem(s)
    expect(p.staff).toHaveLength(11)
    expect(p.requests).toEqual([{ staffId: 's1', day: 2, type: 'off' }])
    expect(p.affinities).toEqual([{ a: 's1', b: 's2', strength: 'avoid' }])
    expect(p.locks.map((l) => l.day)).toEqual([0, 2])
    expect(p.offTarget).toBe(10) // 土日8日＋建国記念の日＋天皇誕生日
    expect(p.maxOffCut).toBe(2)
  })
  it('休止にした人の記録は、終わった月と今月では残し、再作成しても変えない', () => {
    const s = source({ rows: { s0: [day, night], s1: [day] }, locks: { s1: [0] } })
    s.staff[0]!.active = false
    s.staff[2]!.active = false // この月の記録がない人
    expect(buildProblem(s).staff.map((x) => x.id)).not.toContain('s0')
    const p = buildProblem({ ...s, keepInactive: true })
    expect(p.staff.map((x) => x.id)).toContain('s0')
    expect(p.staff.map((x) => x.id)).not.toContain('s2')
    expect(p.locks.filter((l) => l.staffId === 's0')).toHaveLength(27) // 28日のうち、明けの1日を除く
    expect(p.locks.filter((l) => l.staffId === 's1')).toHaveLength(1)
  })
  it('当直を減らすと、満たせなくなった当直者の条件も減らす', () => {
    const s = source()
    s.settings.night.skills = [{ sectionId: 'icu', minLevel: 2, count: 2 }]
    expect(buildProblem(s).night.skills).toEqual([{ sectionId: 'icu', minLevel: 2, count: 1 }])
    s.settings.night.need = 0
    expect(buildProblem(s).night.skills).toEqual([])
  })
  it('組み立てた問題を解き、固定と前月からの引き継ぎを守って保存形式へ戻せる', async () => {
    const s = source({ previous: { s2: [day, night] }, rows: { s3: [rest, rest, night] }, locks: { s3: [2] } })
    const p = buildProblem(s)
    const { plan } = solve(await loadHighs(), p, { timeLimit: 30 })
    expect(check(p, plan!).filter((i) => i.severity === 'error')).toEqual([])
    const rows = rowsOf(p, plan!)
    expect(rows.s2![0]!.after).toBe(true)
    expect(rows.s3![2]).toEqual(night)
    expect(planOf(p, rows)).toEqual(plan)
  })
})

describe('表示', () => {
  it('部門の短い名前が重ならない', () => {
    expect(shortNames([{ id: 'a', name: '透析' }, { id: 'b', name: '人工心肺' }, { id: 'c', name: '人工呼吸' }]))
      .toEqual({ a: '透', b: '人工心', c: '人工呼' })
    expect(shortNames([{ id: 'a', name: 'ICU' }, { id: 'b', name: 'ME機器' }, { id: 'c', name: 'A棟' }])).toEqual({ a: 'IC', b: 'ME', c: 'A' })
  })
  it('欄の表記', () => {
    const short = { dialysis: '透', or: '手' }
    expect([day, night, after, rest, { ...rest, onCall: 'or' }, { ...rest, night: true }].map((c) => cellLabel(c, short)))
      .toEqual(['透', '透当', '明', '休', '休*手', '当'])
  })
  it('CSVは、数式や引用符を含む氏名でも安全に開ける', () => {
    const csv = toCsv('1月', ['2027-01-01'], [{ id: 'x', name: '=1+1' }, { id: 'y', name: 'A"B' }], { x: [day], y: [rest] }, [{ id: 'dialysis', name: '透析' }])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain(`"'=1+1","透"`)
    expect(csv).toContain('"A""B","休"')
  })
  it('公休の過不足を、日数ごとにまとめる', () => {
    const p = buildProblem(source())
    const off = (id: string, amount: number) => ({ severity: 'warn' as const, code: 'off-count' as const, day: null, staffIds: [id], amount })
    const groups = groupIssues([off('s0', -1), off('s1', -2), off('s2', -1), off('s3', -2), off('s4', -2), off('s5', -2)])
    expect(groups.map((i) => describeIssue(i, p))).toEqual(['S0さん、S2さんの公休が1日少ないです', '4名の公休が2日少ないです'])
  })
  it('同じ種類の指摘を、短い名前と数にまとめる', () => {
    const p = buildProblem(source())
    const kinds = issueKinds(groupIssues(check(p, planOf(p, {}))), p)
    const weekdays = p.days.filter((d) => p.sections.find((k) => k.name === '透析')!.demand[d.kind].need > 0).length
    expect(kinds.map((k) => `${k.label} ${k.count}`)).toEqual(expect.arrayContaining([`当直不足 ${p.days.length}日`, `透析不足 ${weekdays}日`]))
    expect(kinds.flatMap((k) => k.issues)).toHaveLength(groupIssues(check(p, planOf(p, {}))).length)
    expect(new Set(kinds.map((k) => k.label)).size).toBe(kinds.length)
    const issue = { severity: 'warn' as const, day: 0, amount: 1 }
    expect(issueKinds([{ ...issue, code: 'off-wish', staffIds: ['s0'] }, { ...issue, code: 'no-night', staffIds: ['s0'] },
      { ...issue, code: 'off-count', day: null, staffIds: ['s0', 's1'], amount: -1 }, { ...issue, code: 'off-count', day: null, staffIds: ['s2'], amount: 1 }], p)
      .map((k) => `${k.label} ${k.count}`)).toEqual(['希望がかなわない 2件', '公休が少ない 2名', '公休が多い 1名'])
  })
  it('警告を日本語で説明する', () => {
    const p = buildProblem(source())
    const texts = check(p, planOf(p, {})).map((i) => describeIssue(i, p))
    expect(texts).toContain('当直が1名不足しています')
    expect(texts).toContain('透析が4名不足しています')
    expect(texts.join()).not.toMatch(/undefined|削除した部門/)
  })
})
