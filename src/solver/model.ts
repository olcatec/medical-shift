import type { ModelData } from 'highs'
import { weeksOf } from '../domain/calendar.ts'
import type { Cell, Plan, Problem } from '../domain/types.ts'

/**
 * 違反1件あたりの重み。優先順位は
 * 必要人数・習熟度 ＞ 公休数 ＞ 相性「強く避ける」 ＞ 公平さ・希望 ＞ 相性「できれば避ける」
 */
export const WEIGHTS = {
  nightShort: 3000,
  sectionShort: 1000,
  nightSkillShort: 800,
  leaderShort: 600,
  /** 公休が1日・2日・3日以上足りない場合。後ほど重くして、特定の人への偏りを防ぐ */
  offUnder: [300, 400, 500],
  affinityStrong: 150,
  offOver: 40,
  nightFairness: 30,
  offWish: 20,
  workWish: 20,
  weekendFairness: 10,
  restAfterNight: 4,
  affinityAvoid: 3,
  training: 3,
  surplus: 1,
  sectionSwitch: 4,
} as const

/** 研修中のスタッフに、部門ごとに確保したい月あたりの研修日数 */
const TRAINING_DAYS = 3

type Term = [col: number, coef: number]

export interface Built {
  data: ModelData & { colCost: number[]; integrality: Int32Array; colLower: number[]; colUpper: number[] }
  /** 部門の割り振りを表す列。段階を分けて解くときに使う */
  workCols: number[]
  /** 当直と休みを表す列 */
  shiftCols: number[]
  /** 部門の継続に関する費用の列。当直と休みを決める段階では考慮しない */
  switchCols: number[]
  decode(x: ArrayLike<number>): Plan
}

export function buildModel(p: Problem): Built {
  const cost: number[] = [], lo: number[] = [], up: number[] = [], int: (0 | 1)[] = []
  const rowLo: number[] = [], rowUp: number[] = [], starts = [0], idx: number[] = [], val: number[] = []
  const col = (c: number, l: number, u: number, i: 0 | 1) => {
    cost.push(c); lo.push(l); up.push(u); int.push(i)
    return cost.length - 1
  }
  const bin = (c = 0) => col(c, 0, 1, 1)
  const slack = (c: number, max = Infinity) => col(c, 0, max, 0)
  const row = (terms: Term[], l: number, u: number) => {
    if (terms.length === 0) return
    for (const [j, a] of terms) { idx.push(j); val.push(a) }
    starts.push(idx.length); rowLo.push(l); rowUp.push(u)
  }
  const fix = (j: number, v: number) => { lo[j] = v; up[j] = v }

  const D = p.days.length
  const eligible = p.staff.filter((s) => s.canNight).length
  const weekendDays = p.days.filter((d) => d.kind !== 'weekday').length
  const dayAndNight = (d: number) => p.night.includesDay && p.days[d]!.kind === 'weekday'

  // work[s][d]: 部門ごとの日勤 / night[s][d]: 当直 / off[s][d]: 休み
  const work: Map<string, number>[][] = []
  const night: (number | null)[][] = []
  const off: number[][] = []
  const switchCols: number[] = []

  p.staff.forEach((s, i) => {
    work.push(p.days.map(() => new Map(
      p.sections.filter((k) => (s.skills[k.id] ?? 0) > 0).map((k) => [k.id, bin()]),
    )))
    night.push(p.days.map(() => (s.canNight ? bin() : null)))
    off.push(p.days.map(() => bin()))
    const carry = p.carry[s.id]

    for (let d = 0; d < D; d++) {
      const w: Term[] = [...work[i]![d]!.values()].map((j) => [j, 1])
      const n = night[i]![d]!
      const prev = d > 0 ? night[i]![d - 1]! : null
      const terms: Term[] = [...w, [off[i]![d]!, 1]]
      if (prev !== null) terms.push([prev, 1])
      if (n !== null && !dayAndNight(d)) terms.push([n, 1])
      const rhs = d === 0 && carry?.daysSinceNight === 1 ? 0 : 1
      row(terms, rhs, rhs)
      if (n !== null && dayAndNight(d)) row([[n, 1], ...w.map(([j]): Term => [j, -1])], -Infinity, 0)
      // 明けの翌日はなるべく休み
      if (n !== null && d + 2 < D) {
        row([[n, 1], [off[i]![d + 2]!, -1], [slack(WEIGHTS.restAfterNight, 1), -1]], -Infinity, 0)
      }
    }

    // 連勤の上限: 連続する (上限+1) 日に必ず休みを含める
    const span = p.maxConsecutive + 1
    for (let d = -(carry?.consecutive ?? 0); d + span <= D; d++) {
      const terms: Term[] = []
      for (let t = Math.max(d, 0); t < d + span; t++) terms.push([off[i]![t]!, 1])
      row(terms, 1, Infinity)
    }

    // 当直の間隔
    if (s.canNight) {
      for (let d = 0; d + 1 < D; d++) {
        const terms: Term[] = []
        for (let t = d; t < Math.min(d + p.night.minGap, D); t++) terms.push([night[i]![t]!, 1])
        row(terms, 0, 1)
      }
      if (carry?.daysSinceNight != null) {
        for (let d = 0; d + carry.daysSinceNight < p.night.minGap && d < D; d++) fix(night[i]![d]!, 0)
      }
      const avg = (p.night.need * D) / eligible
      row([...night[i]!.map((j): Term => [j!, 1]),
        [slack(WEIGHTS.nightFairness), 1], [slack(WEIGHTS.nightFairness), -1]], Math.floor(avg), Math.ceil(avg))
    }

    // 公休数
    row([...off[i]!.map((j): Term => [j, 1]),
      ...WEIGHTS.offUnder.map((w, n): Term => [slack(w, n < WEIGHTS.offUnder.length - 1 ? 1 : Infinity), 1]),
      [slack(WEIGHTS.offOver), -1]], p.offTarget, p.offTarget)

    // 土日祝の出勤の偏り
    const slots = p.days.reduce((sum, day) => day.kind === 'weekday' ? sum
      : sum + p.night.need + p.sections.reduce((a, k) => a + k.demand[day.kind].need, 0), 0)
    if (weekendDays > 0) {
      const terms: Term[] = []
      p.days.forEach((day, d) => {
        if (day.kind === 'weekday') return
        for (const j of work[i]![d]!.values()) terms.push([j, 1])
        if (night[i]![d] !== null) terms.push([night[i]![d]!, 1])
      })
      row([...terms, [slack(WEIGHTS.weekendFairness), -1]], -Infinity, Math.ceil(slots / p.staff.length))
    }

    // 同じ週に担当する部門の数を抑える
    if (s.keepSection) {
      for (const week of weeksOf(p.days)) {
        for (const k of p.sections) {
          if (!((s.skills[k.id] ?? 0) > 0)) continue
          const used = slack(WEIGHTS.sectionSwitch, 1)
          switchCols.push(used)
          for (const d of week) row([[work[i]![d]!.get(k.id)!, 1], [used, -1]], -Infinity, 0)
        }
      }
    }

    // 研修機会
    for (const k of p.sections) {
      if (s.skills[k.id] !== 1) continue
      row([...work[i]!.map((m): Term => [m.get(k.id)!, 1]), [slack(WEIGHTS.training), 1]], TRAINING_DAYS, Infinity)
    }
  })

  p.days.forEach((day, d) => {
    for (const k of p.sections) {
      const at = (test: (level: number) => boolean): Term[] => p.staff.flatMap((s, i): Term[] => {
        const j = work[i]![d]!.get(k.id)
        return j !== undefined && test(s.skills[k.id]!) ? [[j, 1]] : []
      })
      const { need, leaders } = k.demand[day.kind]
      const qualified = at((l) => l >= 2), lead = at((l) => l === 3), trainees = at((l) => l === 1)
      row([...qualified, [slack(WEIGHTS.sectionShort), 1],
        [slack(k.absorbsSurplus ? 0 : WEIGHTS.surplus), -1]], need, need)
      if (leaders > 0) row([...lead, [slack(WEIGHTS.leaderShort), 1]], leaders, Infinity)
      if (trainees.length > 0) row([...trainees, ...lead.map(([j]): Term => [j, -1])], -Infinity, 0)
    }
    const nights = (test: (i: number) => boolean): Term[] => p.staff.flatMap((_, i): Term[] =>
      night[i]![d] !== null && test(i) ? [[night[i]![d]!, 1]] : [])
    row([...nights(() => true), [slack(WEIGHTS.nightShort), 1]], p.night.need, p.night.need)
    for (const r of p.night.skills) {
      row([...nights((i) => (p.staff[i]!.skills[r.sectionId] ?? 0) >= r.minLevel),
        [slack(WEIGHTS.nightSkillShort), 1]], r.count, Infinity)
    }
  })

  const index = new Map(p.staff.map((s, i) => [s.id, i]))
  for (const f of p.affinities) {
    const a = night[index.get(f.a)!]!, b = night[index.get(f.b)!]!
    for (let d = 0; d < D; d++) {
      if (a[d] === null || b[d] === null) continue
      const w = f.strength === 'strong' ? WEIGHTS.affinityStrong : WEIGHTS.affinityAvoid
      row([[a[d]!, 1], [b[d]!, 1], [slack(w, 1), -1]], -Infinity, 1)
    }
  }

  for (const r of p.requests) {
    const j = off[index.get(r.staffId)!]![r.day]!
    if (r.type === 'off') fix(j, 1)
    else cost[j]! += r.type === 'offWish' ? -WEIGHTS.offWish : WEIGHTS.workWish
  }
  for (const l of p.locks) {
    const i = index.get(l.staffId)!
    for (const [id, j] of work[i]![l.day]!) fix(j, id === l.sectionId ? 1 : 0)
    if (night[i]![l.day] !== null) fix(night[i]![l.day]!, l.night ? 1 : 0)
  }

  return {
    data: {
      numCols: cost.length, numRows: rowLo.length,
      colCost: cost, colLower: lo, colUpper: up, rowLower: rowLo, rowUpper: rowUp,
      integrality: Int32Array.from(int),
      matrix: { format: 'csr', numRows: rowLo.length, numCols: cost.length, starts, indices: idx, values: val },
    },
    workCols: work.flatMap((r) => r.flatMap((m) => [...m.values()])),
    shiftCols: [...night.flat().filter((j) => j !== null), ...off.flat()],
    switchCols,
    decode: (x) => p.staff.map((s, i) => p.days.map((_, d): Cell => {
      const on = (j: number | null | undefined) => j != null && x[j]! > 0.5
      return {
        sectionId: [...work[i]![d]!].find(([, j]) => on(j))?.[0] ?? null,
        night: on(night[i]![d]),
        after: d === 0 ? p.carry[s.id]?.daysSinceNight === 1 : on(night[i]![d - 1]),
      }
    })),
  }
}
