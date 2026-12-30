import { serialize, type Persistence } from '../data/local.ts'
import type { RequestDoc } from '../data/schema.ts'
import { demoProblem } from './generate.ts'
import { pairId } from '../domain/requests.ts'

/** 架空の30名のデータ。メモリにだけ置き、どこにも保存しない */
export function demoPersistence(month: string): Persistence {
  const p = demoProblem({ month, onCall: true })
  const requests: Record<string, RequestDoc> = {}
  for (const r of p.requests) {
    const doc = (requests[`${month}_${r.staffId}`] ??= { month, staffId: r.staffId, days: {} })
    doc.days[r.day + 1] = r.type
  }
  let text = serialize({
    staff: Object.fromEntries(p.staff.map((s, order) => [s.id, { name: s.name, order, active: true }])),
    skills: Object.fromEntries(p.staff.map((s) => [s.id, {
      levels: s.skills, canNight: s.canNight, canOnCall: s.canOnCall, keepSection: s.keepSection ?? false }])),
    affinities: Object.fromEntries(p.affinities.map((a) => [pairId(a.a, a.b), a])),
    settings: { main: { sections: p.sections, night: p.night, maxConsecutive: p.maxConsecutive, maxOffCut: p.maxOffCut, setupStep: null } },
    periods: { [month]: { deadline: null, offTarget: p.offTarget } },
    requests, drafts: {}, schedules: {}, versions: {},
  })
  return { load: async () => text, save: async (t) => { text = t } }
}
