import type { AffinityDoc, PeriodDoc, RequestDoc, SettingsDoc, SkillDoc, StaffDoc, WithId } from '../data/schema.ts'
import { daysOfMonth } from './calendar.ts'
import { isOff } from './check.ts'
import { wantsOff } from './requests.ts'
import type { Carry, Cell, Plan, Problem, Request } from './types.ts'

export type Rows = Record<string, Cell[]>
export const DEFAULT_MAX_OFF_CUT = 2

export const emptyCell = (): Cell => ({ sectionId: null, night: false, after: false, onCall: null })
/** 公休数の初期値は、土日祝の日数 */
export const defaultOffTarget = (month: string) => daysOfMonth(month).filter((d) => d.kind !== 'weekday').length

/** 前月のシフトから、連勤と当直を引き継ぐ */
export function carryFrom(cells: Cell[] | undefined): Carry {
  if (!cells) return { consecutive: 0, daysSinceNight: null }
  let consecutive = 0
  while (consecutive < cells.length && !isOff(cells[cells.length - 1 - consecutive]!)) consecutive++
  const last = cells.findLastIndex((c) => c.night)
  return { consecutive, daysSinceNight: last < 0 ? null : cells.length - last }
}

/** 当直の翌日を明けにし、明けの日の予定を消す。日数の過不足も直す */
export function normalizeRow(cells: Cell[] | undefined, length: number, firstAfter: boolean): Cell[] {
  const out: Cell[] = []
  for (let d = 0; d < length; d++) {
    const after = d === 0 ? firstAfter : out[d - 1]!.night
    const c = cells?.[d] ?? emptyCell()
    out.push(after ? { ...emptyCell(), after: true } : { ...c, after: false, onCall: c.night ? null : c.onCall })
  }
  return out
}

export interface Source {
  month: string
  staff: WithId<StaffDoc>[]
  skills: WithId<SkillDoc>[]
  settings: SettingsDoc
  affinities: AffinityDoc[]
  period: PeriodDoc | null
  requests: RequestDoc[]
  /** 翌月の希望 */
  nextRequests?: RequestDoc[]
  /** 前月のシフト */
  previous: Rows | null
  rows: Rows
  /** 固定した日（0始まり）。再作成しても変えない */
  locks: Record<string, number[]>
  /** 終わった月と今月は true。休止にした人の記録を消さずに残す */
  keepInactive?: boolean
}

/** 保存されているデータから、自動作成と検算に渡す問題を組み立てる */
export function buildProblem(s: Source): Problem {
  const days = daysOfMonth(s.month)
  const skills = new Map(s.skills.map((x) => [x.id, x]))
  const staff = s.staff.filter((x) => x.active || (s.keepInactive && s.rows[x.id])).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((x) => {
    const k = skills.get(x.id)
    return {
      id: x.id, name: x.name, skills: k?.levels ?? {},
      canNight: k?.canNight ?? false, canOnCall: k?.canOnCall ?? false, keepSection: k?.keepSection ?? false,
    }
  })
  const ids = new Set(staff.map((x) => x.id))
  const carry = Object.fromEntries(staff.map((x) => [x.id, carryFrom(s.previous?.[x.id])]))
  const inactive = new Set(s.staff.filter((x) => !x.active).map((x) => x.id))
  // 当直の人数を減らしたとき、満たせない条件が残らないようにする
  const nightSkills = s.settings.night.skills.map((r) => ({ ...r, count: Math.min(r.count, s.settings.night.need) })).filter((r) => r.count > 0)
  const base = {
    days, staff, carry, sections: s.settings.sections, night: { ...s.settings.night, skills: nightSkills }, maxConsecutive: s.settings.maxConsecutive,
    maxOffCut: s.settings.maxOffCut ?? DEFAULT_MAX_OFF_CUT, offTarget: s.period?.offTarget ?? defaultOffTarget(s.month),
    affinities: s.affinities.filter((a) => ids.has(a.a) && ids.has(a.b)).map(({ a, b, strength }) => ({ a, b, strength })),
    requests: s.requests.filter((r) => ids.has(r.staffId)).flatMap((r) => Object.entries(r.days)
      .map(([day, type]): Request => ({ staffId: r.staffId, day: Number(day) - 1, type }))
      .filter((q) => q.day >= 0 && q.day < days.length)),
    nextOff: (s.nextRequests ?? []).filter((r) => ids.has(r.staffId) && r.days[1] && wantsOff(r.days[1])).map((r) => r.staffId),
  }
  const plan = planOf({ ...base, locks: [] }, s.rows)
  return {
    ...base,
    locks: staff.flatMap((x, i) => (inactive.has(x.id) ? days.map((_, d) => d) : s.locks[x.id] ?? []) // 休止にした人の予定は変えない
      .filter((d) => d < days.length && !plan[i]![d]!.after) // 明けは前日の当直で決まる
      .map((day) => {
        const { sectionId, night, onCall } = plan[i]![day]!
        return { staffId: x.id, day, sectionId, night, onCall }
      })),
  }
}

export const planOf = (p: Problem, rows: Rows): Plan =>
  p.staff.map((s) => normalizeRow(rows[s.id], p.days.length, p.carry[s.id]?.daysSinceNight === 1))
export const rowsOf = (p: Problem, plan: Plan): Rows => Object.fromEntries(p.staff.map((s, i) => [s.id, plan[i]!]))
