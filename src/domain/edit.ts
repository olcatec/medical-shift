import { planOf, rowsOf } from './build.ts'
import { check, isOff, type Issue } from './check.ts'
import type { Cell, Plan, Problem } from './types.ts'

/** 手直しの影響。worse は増える点、better は減る点（left は残りの数） */
export interface Impact { worse: Issue[]; better: { issue: Issue; left: number }[] }

/** 1つの欄を変えた表。当直の翌日は明けに変わる */
export function withCell(p: Problem, plan: Plan, staffId: string, day: number, cell: Cell): Plan {
  const rows = rowsOf(p, plan)
  return planOf(p, { ...rows, [staffId]: rows[staffId]!.with(day, cell) })
}

/** 2人の予定を入れ替えた表。当直があれば、続く明けの日も入れ替える */
export function swapped(p: Problem, plan: Plan, a: string, b: string, day: number): Plan {
  const rows = rowsOf(p, plan), x = [...rows[a]!], y = [...rows[b]!]
  for (let d = day, night = true; night && d < x.length; d++) {
    night = x[d]!.night || y[d]!.night
    ;[x[d], y[d]] = [y[d]!, x[d]!]
  }
  return planOf(p, { ...rows, [a]: x, [b]: y })
}

/** 固定は今の表から作られ、変えた欄も固定し直すので、比べるときは除く */
const issuesOf = (p: Problem, plan: Plan) => check({ ...p, locks: [] }, plan)
const key = (i: Issue) => `${i.code}|${i.day}|${i.sectionId ?? ''}|${i.staffIds.join()}`

export function compare(before: Issue[], after: Issue[]): Impact {
  const old = new Map(before.map((i) => [key(i), i])), now = new Map(after.map((i) => [key(i), i]))
  const size = (i: Issue | undefined) => Math.abs(i?.amount ?? 0)
  return {
    worse: [...now].filter(([k, i]) => size(i) > size(old.get(k))).map(([, i]) => i),
    better: [...old].filter(([k, i]) => size(i) > size(now.get(k))).map(([k, issue]) => ({ issue, left: size(now.get(k)) })),
  }
}
export const impactOf = (p: Problem, before: Plan, after: Plan) => compare(issuesOf(p, before), issuesOf(p, after))

export interface Candidate { staffId: string; name: string; cell: Cell; nights: number; offs: number; impact: Impact }
/** その日の予定を入れ替えられる人。必ず守る条件の違反が増えない人だけを、影響の少ない順に並べる */
export function swapCandidates(p: Problem, plan: Plan, staffId: string, day: number): Candidate[] {
  const me = plan[p.staff.findIndex((s) => s.id === staffId)]![day]!
  const before = issuesOf(p, plan)
  return p.staff.flatMap((s, i): Candidate[] => {
    const cells = plan[i]!, cell = cells[day]!
    if (s.id === staffId || cell.after || (cell.sectionId === me.sectionId && cell.night === me.night && cell.onCall === me.onCall)) return []
    const impact = compare(before, issuesOf(p, swapped(p, plan, staffId, s.id, day)))
    if (impact.worse.some((w) => w.severity === 'error')) return []
    return [{ staffId: s.id, name: s.name, cell, nights: cells.filter((c) => c.night).length, offs: cells.filter(isOff).length, impact }]
  }).sort((a, b) => a.impact.worse.length - b.impact.worse.length || Number(isOff(b.cell)) - Number(isOff(a.cell)) || a.nights - b.nights)
}
