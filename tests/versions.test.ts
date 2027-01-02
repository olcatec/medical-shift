import { describe, expect, it } from 'vitest'
import type { ScheduleDoc, VersionDoc } from '../src/data/schema.ts'
import { emptyCell } from '../src/domain/build.ts'
import { check } from '../src/domain/check.ts'
import { dutiesOf } from '../src/domain/duties.ts'
import { compare, impactOf, swapCandidates, swapped, withCell } from '../src/domain/edit.ts'
import { publishedMessage } from '../src/domain/message.ts'
import type { Cell, Plan } from '../src/domain/types.ts'
import { diffShifts, netChanges, publishWrites, sameSnapshot, type Snapshot } from '../src/domain/versions.ts'
import { small } from './helpers.ts'

const work: Cell = { ...emptyCell(), sectionId: 'a' }, off = emptyCell(), night: Cell = { ...work, night: true }, after: Cell = { ...off, after: true }
const names = (ids: string[]) => ids.map((id) => ({ id, name: `技士${id}` }))
const shot = (rows: Snapshot['rows']): Snapshot => ({ rows, staff: names(Object.keys(rows)), sections: [{ id: 'a', name: '透析' }] })
const at = (n: number) => new Date(Date.UTC(2027, 0, n))

/** 公開を続けて行い、保存された内容を返す */
function publishAll(...shots: Snapshot[]) {
  let published: ScheduleDoc | null = null
  const versions: VersionDoc[] = []
  shots.forEach((snapshot, i) => {
    for (const w of publishWrites({ month: '2027-02', snapshot, published, versions: [...versions], note: `${i + 1}回目`, by: '管理者', now: at(i + 1) }).writes) {
      if (w.type === 'delete') continue
      if (w.collection === 'versions') versions.push(w.data)
      if (w.collection === 'schedules') published = w.data
    }
  })
  return { published: published! as ScheduleDoc, versions }
}

describe('版の管理', () => {
  it('公開のたびに控えが増え、前の版は変わらない', () => {
    const { published, versions } = publishAll(shot({ s: [work, off] }), shot({ s: [off, work] }))
    expect(versions.map((v) => [v.version, v.note, v.rows.s![0]!.sectionId])).toEqual([[1, '1回目', 'a'], [2, '2回目', null]])
    expect(published.version).toBe(2)
    expect(published.changes).toEqual([{ version: 2, at: at(2), note: '2回目', staff: { s: [
      { day: 1, before: '透析', after: '休み' }, { day: 2, before: '休み', after: '透析' }] } }])
  })
  it('公開した内容と下書きが同じかどうかは、項目の順番によらない', () => {
    const a = shot({ s: [work], t: [off] }), { onCall, ...others } = work
    expect(sameSnapshot(a, { ...a, rows: { t: [off], s: [{ onCall, ...others }] } })).toBe(true)
    expect(sameSnapshot(a, { ...a, rows: { s: [off], t: [off] } })).toBe(false)
  })
  it('案内文: 最初は公開、次からは変更と、予定が変わった人を知らせる', () => {
    const first = publishAll(shot({ s: [work], t: [off] })), second = publishAll(shot({ s: [work], t: [off] }), shot({ s: [off], t: [off] }))
    expect(publishedMessage('2027-02', first.published, first.versions, 'https://x')).toBe('2027年2月のシフトを公開しました（第1版）。\n1回目\nhttps://x/shifts/2027-02')
    expect(publishedMessage('2027-02', second.published, second.versions, 'https://x'))
      .toBe('2027年2月のシフトを変更しました（第2版）。\n2回目\n予定が変わった方: 技士s\nhttps://x/shifts/2027-02')
  })
  it('最初の版に変更の記録はなく、記録は直近の5版だけを残す', () => {
    expect(publishAll(shot({ s: [work] })).published.changes).toEqual([])
    const { published, versions } = publishAll(...Array.from({ length: 8 }, (_, i) => shot({ s: [i % 2 ? work : off] })))
    expect(published.changes!.map((c) => c.version)).toEqual([8, 7, 6, 5, 4])
    expect(versions).toHaveLength(8)
  })
  it('版の管理を始める前に公開したシフトを、第1版として残す', () => {
    const old: ScheduleDoc = { ...shot({ s: [work] }), updatedAt: at(1) }
    const { version, writes } = publishWrites({ month: '2027-02', snapshot: shot({ s: [off] }), published: old, versions: [], note: '', by: '', now: at(2) })
    expect(version).toBe(2)
    expect(writes.map((w) => `${w.collection}/${w.id}`)).toEqual(['versions/2027-02_001', 'versions/2027-02_002', 'schedules/2027-02'])
  })
  it('公開を取り消したあとも番号は続き、最後の版と比べる', () => {
    const { versions } = publishAll(shot({ s: [off] }), shot({ s: [work] }))
    const { version, writes } = publishWrites({ month: '2027-02', snapshot: shot({ s: [night] }), published: null, versions, note: '', by: '', now: at(3) })
    expect(version).toBe(3)
    expect((writes.at(-1) as { data: ScheduleDoc }).data.changes![0]!.staff).toEqual({ s: [{ day: 1, before: '透析', after: '透析・当直' }] })
  })
  it('部門の名前を変えただけでは、予定の変更にしない', () => {
    expect(diffShifts(shot({ s: [work] }), { ...shot({ s: [work] }), sections: [{ id: 'a', name: '血液浄化' }] })).toEqual({})
  })
  it('途中で加わった人と外れた人は、勤務のある日だけを出す', () => {
    expect(diffShifts(shot({ old: [work, off] }), shot({ new: [off, work] }))).toEqual({
      old: [{ day: 1, before: '透析', after: 'なし' }], new: [{ day: 2, before: 'なし', after: '透析' }] })
  })
  it('元に戻った日は、変わった日に数えない', () => {
    const { published } = publishAll(shot({ s: [work, work] }), shot({ s: [off, off] }), shot({ s: [work, night] }))
    expect(netChanges(published.changes!, 's')).toEqual([{ day: 2, before: '透析', after: '透析・当直' }])
  })
})

describe('手直しの影響と入れ替え', () => {
  const p = small()
  /** 当直は1日だけ s0。s3 は毎日休み */
  const plan: Plan = p.staff.map((s) => p.days.map((_, d) => s.id === 's0' ? (d === 0 ? night : d === 1 ? after : work) : s.id === 's3' ? off : work))

  it('変えたことで増える点と減る点を分ける', () => {
    const impact = impactOf(p, plan, withCell(p, plan, 's0', 0, off))
    expect(impact.worse.map((i) => [i.code, i.day])).toContainEqual(['night-short', 0])
    expect(impact.worse.map((i) => i.code)).not.toContain('off-cut-over')
    expect(impact.better.map((b) => b.issue.code)).toContain('off-count')
  })
  it('不足の人数が増えた分だけを悪化とする', () => {
    const issue = (amount: number) => [{ severity: 'warn' as const, code: 'night-short' as const, day: 0, staffIds: [], amount }]
    expect(compare(issue(1), issue(2)).worse).toHaveLength(1)
    expect(compare(issue(2), issue(1))).toEqual({ worse: [], better: [{ issue: issue(2)[0], left: 1 }] })
    expect(compare(issue(1), issue(1))).toEqual({ worse: [], better: [] })
  })
  it('当直を入れ替えると、明けの日も入れ替わる', () => {
    const next = swapped(p, plan, 's0', 's1', 0)
    expect(next[0]!.slice(0, 3)).toEqual([work, work, work])
    expect(next[1]!.slice(0, 3)).toEqual([night, after, work])
  })
  it('入れ替えの候補に、違反が増える人を出さない', () => {
    const q = { ...p, staff: p.staff.map((s) => (s.id === 's2' ? { ...s, canNight: false } : s)), requests: [{ staffId: 's4', day: 1, type: 'off' as const }] }
    const ids = swapCandidates(q, plan, 's0', 0).map((c) => c.staffId)
    expect(ids).toContain('s1')
    expect(ids).not.toContain('s2') // 当直に入らない
    expect(ids).not.toContain('s4') // 翌日が休み必須
    for (const id of ids) {
      const errors = (x: Plan) => check(q, x).filter((i) => i.severity === 'error').length
      expect(errors(swapped(q, plan, 's0', id, 0))).toBeLessThanOrEqual(errors(plan))
    }
  })
})

describe('自分の直近の勤務', () => {
  const doc = (cells: Cell[]): ScheduleDoc => ({ ...shot({ me: cells }), updatedAt: at(1) })
  const month = (n: number, change: Record<number, Cell>) => Array.from({ length: n }, (_, i) => change[i + 1] ?? work)

  it('今日、明日、次の当直とオンコールを、月をまたいで探す', () => {
    const jan = doc(month(31, { 30: night, 31: after })), feb = doc(month(28, { 2: { ...off, onCall: 'a' }, 5: night }))
    const d = dutiesOf({ '2027-02': feb, '2027-01': jan }, 'me', '2027-01-31')
    expect([d.today?.text, d.tomorrow?.day.date, d.night?.day.date, d.onCall?.day.date]).toEqual(['当直明け', '2027-02-01', '2027-02-05', '2027-02-02'])
    expect(dutiesOf({ '2027-01': jan }, 'me', '2027-01-30').today?.text).toBe('透析・当直')
  })
  it('公開されていない月や、シフトに入っていない人は空になる', () => {
    const none = { today: null, tomorrow: null, night: null, onCall: null }
    expect(dutiesOf({ '2027-01': null }, 'me', '2027-01-05')).toEqual(none)
    expect(dutiesOf({ '2027-01': doc(month(31, {})) }, 'other', '2027-01-05')).toEqual(none)
  })
})
