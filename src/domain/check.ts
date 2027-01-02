import { weeksOf } from './calendar.ts'
import { hasDuty, wantsOff } from './requests.ts'
import type { Cell, Plan, Problem, Request, Section, Staff } from './types.ts'

export interface Issue {
  /** error: 必ず守る条件の違反 / warn: 避けられなかった条件 */
  severity: 'error' | 'warn'
  code:
    | 'required-off' | 'before-off' | 'unskilled' | 'after-night' | 'consecutive' | 'night-gap'
    | 'night-ineligible' | 'trainee-alone' | 'lock' | 'cell'
    | 'section-short' | 'lead-short' | 'lead-none' | 'night-short' | 'night-skill-short'
    | 'affinity-strong' | 'affinity-avoid' | 'off-count' | 'off-wish' | 'work-wish' | 'no-night'
    | 'section-switch' | 'off-cut-over' | 'oncall-short' | 'oncall-invalid'
  day: number | null
  /** 1日に決まらない指摘で、関係する日 */
  days?: number[]
  staffIds: string[]
  sectionId?: string
  amount: number
}

/** 人手が足りないことを表す指摘。重い順 */
export const SHORTAGES: Issue['code'][] = ['night-short', 'section-short', 'night-skill-short', 'oncall-short']

/** 当直者の習熟度を踏まえて、その夜に必要なオンコールの人数 */
export function onCallNeed(p: Problem, k: Section, day: number, onNight: Staff[]): number {
  if (!k.onCall) return 0
  const { need, skipLevel } = k.onCall
  const covered = skipLevel !== null && onNight.some((s) => (s.skills[k.id] ?? 0) >= skipLevel)
  return covered ? 0 : need[p.days[day]!.kind]
}

/** 公休に数える日。オンコールだけの日も含む */
export const isOff = (c: Cell) => c.sectionId === null && !c.night && !c.after
/** 希望どおりの予定か */
export const isMet = (type: Request['type'], c: Cell) =>
  type === 'off' ? isOff(c) && c.onCall === null : type === 'offWish' ? isOff(c) : type === 'workWish' ? !isOff(c) : !hasDuty(c)

const UNMET = { off: 'required-off', offWish: 'off-wish', workWish: 'work-wish', noNight: 'no-night' } as const

/**
 * シフト案の検算。手直し画面の警告にも使う。
 * ソルバーの誤りを検出できるよう、solver/ のコードには依存させない。
 */
export function check(p: Problem, plan: Plan): Issue[] {
  const issues: Issue[] = []
  const add = (
    severity: Issue['severity'], code: Issue['code'], day: number | null,
    staffIds: string[], amount = 1, sectionId?: string,
  ) => issues.push({ severity, code, day, staffIds, amount, ...(sectionId ? { sectionId } : {}) })
  const row = new Map(p.staff.map((s, i) => [s.id, i]))
  const cell = (staffId: string, day: number) => plan[row.get(staffId)!]![day]!

  p.staff.forEach((s, i) => {
    const cells = plan[i]!
    const carry = p.carry[s.id]
    let run = carry?.consecutive ?? 0
    let lastNight = carry?.daysSinceNight != null ? -carry.daysSinceNight : -Infinity
    cells.forEach((c, d) => {
      const shouldBeAfter = d === 0 ? carry?.daysSinceNight === 1 : cells[d - 1]!.night
      if (c.after !== shouldBeAfter) add('error', 'after-night', d, [s.id])
      if (c.after && (c.sectionId !== null || c.night)) add('error', 'after-night', d, [s.id])
      const dayAndNight = p.night.includesDay && p.days[d]!.kind === 'weekday'
      if (c.night && dayAndNight !== (c.sectionId !== null)) add('error', 'cell', d, [s.id])
      if (c.night) {
        if (!s.canNight) add('error', 'night-ineligible', d, [s.id])
        if (d - lastNight < p.night.minGap) add('error', 'night-gap', d, [s.id])
        lastNight = d
      }
      if (c.sectionId !== null && (s.skills[c.sectionId] ?? 0) === 0) {
        add('error', 'unskilled', d, [s.id], 1, c.sectionId)
      }
      if (c.onCall !== null && (!s.canOnCall || c.night || c.after || (s.skills[c.onCall] ?? 0) < 2)) {
        add('error', 'oncall-invalid', d, [s.id], 1, c.onCall)
      }
      run = isOff(c) ? 0 : run + 1
      // 月末の当直は、翌月の初日の明けまで数える。前月末の当直による初日の明けは、今月では避けられない
      const last = run + (d === cells.length - 1 && c.night ? 1 : 0)
      if (last > p.maxConsecutive && !(d === 0 && shouldBeAfter)) add('error', 'consecutive', d, [s.id])
    })
    const offs = cells.filter(isOff).length
    if (p.offTarget - offs > p.maxOffCut) add('warn', 'off-cut-over', null, [s.id], p.offTarget - offs)
    else if (offs !== p.offTarget) add('warn', 'off-count', null, [s.id], offs - p.offTarget)
    if (s.keepSection) {
      for (const week of weeksOf(p.days)) {
        const worked = week.filter((d) => cells[d]!.sectionId !== null), used = new Set(worked.map((d) => cells[d]!.sectionId))
        if (used.size > 1) issues.push({ severity: 'warn', code: 'section-switch', day: week[0]!, days: worked, staffIds: [s.id], amount: used.size - 1 })
      }
    }
  })

  // 責任者が1人も登録されていない部門は、日ごとではなく1件にまとめて知らせる
  const noLead = new Set(p.sections.filter((k) => p.days.some((day) => k.demand[day.kind].need > 0)
    && !p.staff.some((s) => s.skills[k.id] === 3)).map((k) => k.id))
  for (const id of noLead) add('error', 'lead-none', null, [], 1, id)

  p.days.forEach((day, d) => {
    for (const k of p.sections) {
      const here = p.staff.filter((_, i) => plan[i]![d]!.sectionId === k.id)
      const at = (min: number) => here.filter((s) => (s.skills[k.id] ?? 0) >= min).length
      const { need } = k.demand[day.kind]
      const trainees = here.filter((s) => s.skills[k.id] === 1)
      if (at(2) < need) add('warn', 'section-short', d, [], need - at(2), k.id)
      if (need > 0 && at(3) === 0 && !noLead.has(k.id)) add('error', 'lead-short', d, [], 1, k.id)
      if (trainees.length > at(3)) add('error', 'trainee-alone', d, trainees.map((s) => s.id), 1, k.id)
    }
    const onNight = p.staff.filter((_, i) => plan[i]![d]!.night)
    if (onNight.length < p.night.need) add('warn', 'night-short', d, [], p.night.need - onNight.length)
    for (const k of p.sections) {
      const lack = onCallNeed(p, k, d, onNight) - p.staff.filter((_, i) => plan[i]![d]!.onCall === k.id).length
      if (lack > 0) add('warn', 'oncall-short', d, [], lack, k.id)
    }
    for (const r of p.night.skills) {
      const n = onNight.filter((s) => (s.skills[r.sectionId] ?? 0) >= r.minLevel).length
      if (n < r.count) add('warn', 'night-skill-short', d, [], r.count - n, r.sectionId)
    }
    for (const f of p.affinities) {
      if (cell(f.a, d).night && cell(f.b, d).night) {
        add('warn', f.strength === 'strong' ? 'affinity-strong' : 'affinity-avoid', d, [f.a, f.b])
      }
    }
  })

  for (const r of p.requests) {
    if (!isMet(r.type, cell(r.staffId, r.day))) add(r.type === 'off' ? 'error' : 'warn', UNMET[r.type], r.day, [r.staffId])
    if (wantsOff(r.type) && r.day > 0 && hasDuty(cell(r.staffId, r.day - 1))) add('error', 'before-off', r.day - 1, [r.staffId])
  }
  const last = p.days.length - 1
  for (const id of p.nextOff ?? []) if (hasDuty(cell(id, last))) add('error', 'before-off', last, [id])
  for (const l of p.locks) {
    const c = cell(l.staffId, l.day)
    if (c.sectionId !== l.sectionId || c.night !== l.night || c.onCall !== l.onCall) add('error', 'lock', l.day, [l.staffId])
  }
  return issues
}
