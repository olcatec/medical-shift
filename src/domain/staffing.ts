import { onCallNeed } from './check.ts'
import type { Plan, Problem } from './types.ts'

/** cells は日ごとの [いる人数, 必要な人数] */
export interface Headcount { name: string; cells: [number, number][] }

/** 部門、当直、オンコールの、日ごとの人数。見習いは数えない */
export function headcounts(p: Problem, plan: Plan): Headcount[] {
  const line = (name: string, at: (day: number) => [number, number]): Headcount => ({ name, cells: p.days.map((_, d) => at(d)) })
  const onNight = (d: number) => p.staff.filter((_, i) => plan[i]![d]!.night)
  return [
    ...p.sections.map((k) => line(k.name, (d) => [
      p.staff.filter((s, i) => plan[i]![d]!.sectionId === k.id && (s.skills[k.id] ?? 0) >= 2).length, k.demand[p.days[d]!.kind].need])),
    ...(p.night.need > 0 ? [line('当直', (d) => [onNight(d).length, p.night.need])] : []),
    ...p.sections.filter((k) => k.onCall && Object.values(k.onCall.need).some((n) => n > 0)).map((k) => line(`${k.name}オンコール`, (d) => [
      plan.filter((r) => r[d]!.onCall === k.id).length, onCallNeed(p, k, d, onNight(d))])),
  ]
}
