import type { Problem } from './types.ts'

export interface Conflict {
  code: 'off-after-night' | 'off-locked' | 'lock-after-night' | 'lock-unskilled' | 'lock-night-ineligible' | 'consecutive'
  staffId: string
  day: number
}

/** 計算前に、必ず守る条件どうしの矛盾を探す。1件でもあると案は作れない */
export function findConflicts(p: Problem): Conflict[] {
  const out: Conflict[] = []
  for (const s of p.staff) {
    const carry = p.carry[s.id]
    const locks = new Map(p.locks.filter((l) => l.staffId === s.id).map((l) => [l.day, l]))
    const off = new Set(p.requests.filter((r) => r.staffId === s.id && r.type === 'off').map((r) => r.day))
    const add = (code: Conflict['code'], day: number) => out.push({ code, staffId: s.id, day })
    let run = carry?.consecutive ?? 0
    p.days.forEach((_, d) => {
      const lock = locks.get(d)
      const works = !!lock && (lock.sectionId !== null || lock.night)
      const after = d === 0 ? carry?.daysSinceNight === 1 : !!locks.get(d - 1)?.night
      if (after && off.has(d)) add('off-after-night', d)
      if (works && off.has(d)) add('off-locked', d)
      if (works && after) add('lock-after-night', d)
      if (lock?.sectionId && (s.skills[lock.sectionId] ?? 0) === 0) add('lock-unskilled', d)
      if (lock?.night && !s.canNight) add('lock-night-ineligible', d)
      run = works || after ? run + 1 : 0
      if (run > p.maxConsecutive) add('consecutive', d)
    })
  }
  return out
}
