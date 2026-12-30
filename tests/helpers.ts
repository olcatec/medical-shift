import type { Level, Problem, Staff } from '../src/domain/types.ts'

/** 1部門・7日間・当直1名の小さな問題 */
export function small(over: Partial<Problem> = {}, n = 6): Problem {
  const staff: Staff[] = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, name: `S${i}`, skills: { a: (i === 0 ? 3 : 2) as Level }, canNight: true, canOnCall: true,
  }))
  const demand = { need: 2, leaders: 0 }
  return {
    days: Array.from({ length: 7 }, (_, i) => ({ date: `2027-02-0${i + 1}`, kind: 'weekday' as const })),
    staff,
    sections: [{ id: 'a', name: 'A', demand: { weekday: demand, saturday: demand, sunday: demand, holiday: demand } }],
    night: { need: 1, includesDay: true, minGap: 3, skills: [] },
    maxConsecutive: 5, offTarget: 2, maxOffCut: 7, requests: [], affinities: [], locks: [], carry: {}, ...over,
  }
}
