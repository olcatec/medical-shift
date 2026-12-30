import { parse, type Data } from '../src/data/local.ts'
import { demoPersistence } from '../src/demo/data.ts'
import { addMonths } from '../src/domain/calendar.ts'
import type { ScheduleDoc } from '../src/data/schema.ts'
import type { Level, Problem, Staff } from '../src/domain/types.ts'

/** 1部門・7日間・当直1名の小さな問題。先頭の3名が責任者 */
export function small(over: Partial<Problem> = {}, n = 6): Problem {
  const staff: Staff[] = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, name: `S${i}`, skills: { a: (i < 3 ? 3 : 2) as Level }, canNight: true, canOnCall: true,
  }))
  const demand = { need: 2 }
  return {
    days: Array.from({ length: 7 }, (_, i) => ({ date: `2027-02-0${i + 1}`, kind: 'weekday' as const })),
    staff,
    sections: [{ id: 'a', name: 'A', demand: { weekday: demand, saturday: demand, sunday: demand, holiday: demand } }],
    night: { need: 1, includesDay: true, minGap: 3, skills: [] },
    maxConsecutive: 5, offTarget: 2, maxOffCut: 7, requests: [], affinities: [], locks: [], carry: {}, ...over,
  }
}

/** 架空の30名のデータに、過去の希望とシフトを足したもの。extra は足す希望の件数 */
export async function sample(extra = 0): Promise<Data> {
  const data = parse((await demoPersistence('2027-02').load())!)
  const ids = Object.keys(data.staff)
  for (let i = 0; i < extra; i++) {
    const month = addMonths('2027-01', -Math.floor(i / ids.length)), staffId = ids[i % ids.length]!
    data.requests[`${month}_${staffId}`] = { month, staffId, days: { 3: 'off', 31: 'workWish' } }
  }
  const cells = Array.from({ length: 28 }, (_, d) => ({ sectionId: d % 7 ? 'or' : null, night: false, after: false, onCall: null }))
  const rows = Object.fromEntries(ids.map((id) => [id, cells]))
  data.drafts['2027-02'] = { rows, locks: { [ids[0]!]: [0, 27] }, updatedAt: new Date('2027-01-20T01:02:03Z') }
  data.schedules['2027-02'] = { rows, staff: ids.map((id) => ({ id, name: (data.staff[id] as { name: string }).name })), sections: [{ id: 'or', name: '手術室' }], updatedAt: new Date('2027-01-21T00:00:00Z') }
  const { updatedAt, ...snapshot } = data.schedules['2027-02'] as ScheduleDoc
  data.versions['2027-02_001'] = { ...snapshot, month: '2027-02', version: 1, publishedAt: updatedAt, publishedBy: '管理者', note: '' }
  data.schedules['2027-02'] = { ...snapshot, updatedAt, version: 2, changes: [{ version: 2, at: updatedAt, note: '急な欠員', staff: { [ids[0]!]: [{ day: 3, before: '休み', after: '手術室' }] } }] }
  data.periods['2027-01'] = { deadline: new Date('2026-12-10T14:59:59Z'), offTarget: 11 }
  return data
}
