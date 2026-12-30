import type { Problem, Section } from './types.ts'

export interface Conflict {
  code: 'off-after-night' | 'off-locked' | 'lock-after-night' | 'lock-unskilled' | 'lock-night-ineligible' | 'lock-night-day'
    | 'lock-night-gap' | 'lock-oncall' | 'lock-removed' | 'consecutive'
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
    let lastNight = carry?.daysSinceNight != null ? -carry.daysSinceNight : -Infinity
    p.days.forEach((day, d) => {
      const lock = locks.get(d)
      const works = !!lock && (lock.sectionId !== null || lock.night)
      const after = d === 0 ? carry?.daysSinceNight === 1 : !!locks.get(d - 1)?.night
      if (after && off.has(d)) add('off-after-night', d)
      if ((works || lock?.onCall) && off.has(d)) add('off-locked', d)
      if (works && after) add('lock-after-night', d)
      const removed = (id: string, ok: (k: Section) => boolean) => !p.sections.some((k) => k.id === id && ok(k))
      if ((lock?.sectionId && removed(lock.sectionId, () => true))
        || (lock?.onCall && removed(lock.onCall, (k) => (k.onCall?.need[day.kind] ?? 0) > 0))) add('lock-removed', d)
      else if (lock?.sectionId && (s.skills[lock.sectionId] ?? 0) === 0) add('lock-unskilled', d)
      if (lock?.night && !s.canNight) add('lock-night-ineligible', d)
      if (lock?.night) {
        // 平日の当直は、設定に応じて日勤とあわせるか、当直だけにする
        if ((p.night.includesDay && day.kind === 'weekday') !== (lock.sectionId !== null)) add('lock-night-day', d)
        if (d - lastNight < p.night.minGap) add('lock-night-gap', d)
        lastNight = d
      }
      if (lock?.onCall && (!s.canOnCall || lock.night || after || (s.skills[lock.onCall] ?? 0) < 2)) add('lock-oncall', d)
      run = works || after ? run + 1 : 0
      const last = run + (d === p.days.length - 1 && lock?.night ? 1 : 0)
      if (last > p.maxConsecutive && !(d === 0 && after)) add('consecutive', d)
    })
  }
  return out
}
