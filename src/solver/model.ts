import type { ModelData } from 'highs'
import { weeksOf } from '../domain/calendar.ts'
import { wantsOff } from '../domain/requests.ts'
import type { Cell, Plan, Problem } from '../domain/types.ts'

/**
 * 違反1件あたりの重み。優先順位は
 * 上限を超える公休の削減 ＞ 当直の人数 ＞ 責任者 ＞ 必要人数・習熟度 ＞ 当直とオンコールの免除希望 ＞ 公休数 ＞ 相性「強く避ける」 ＞ 公平さ・希望 ＞ 相性「できれば避ける」
 */
export const WEIGHTS = {
  /** 上限を超えて公休を減らす場合 */
  offCutOver: 5000,
  nightShort: 3000,
  /** 動いている部門に責任者がいない。人が足りずどうしても置けない日だけ許す */
  leadShort: 2000,
  sectionShort: 1000,
  onCallShort: 900,
  nightSkillShort: 800,
  /** 免除を希望した日の当直とオンコール。ほかに入れる人がいない日だけ許す */
  noNight: 700,
  /** 公休を減らす1日目の重み。2日目以降は offUnderStep ずつ重くして、特定の人への偏りを防ぐ */
  offUnder: 300,
  offUnderStep: 80,
  affinityStrong: 150,
  offOver: 40,
  nightFairness: 30,
  offWish: 20,
  workWish: 20,
  weekendFairness: 10,
  onCallOnOffWish: 10,
  onCallOnDayOff: 6,
  restAfterNight: 4,
  /** オンコール n 回目の重みは n 倍。回数を減らしつつ、偏りも防ぐ */
  onCallCount: 2,
  affinityAvoid: 3,
  training: 3,
  surplus: 1,
  sectionSwitch: 4,
} as const

/** 見習いのスタッフに、部門ごとに確保したい月あたりの日数 */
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
  // onCall[s][d]: 部門ごとのオンコール
  const onCall: Map<string, number>[][] = []

  p.staff.forEach((s, i) => {
    work.push(p.days.map(() => new Map(
      p.sections.filter((k) => (s.skills[k.id] ?? 0) > 0).map((k) => [k.id, bin()]),
    )))
    night.push(p.days.map(() => (s.canNight ? bin() : null)))
    off.push(p.days.map(() => bin()))
    onCall.push(p.days.map((day) => new Map(!s.canOnCall ? [] : p.sections
      .filter((k) => (k.onCall?.need[day.kind] ?? 0) > 0 && (s.skills[k.id] ?? 0) >= 2).map((k) => [k.id, bin()]))))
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

    // オンコール: 1日1部門まで。当直と明けの日には付けない。平日はなるべく出勤している人に付ける
    const calls: Term[] = []
    p.days.forEach((day, d) => {
      const c = [...onCall[i]![d]!.values()].map((j): Term => [j, 1])
      if (c.length === 0) return
      calls.push(...c)
      const n = night[i]![d]!, prev = d > 0 ? night[i]![d - 1]! : null
      row([...c, ...(n === null ? [] : [[n, 1] as Term]), ...(prev === null ? [] : [[prev, 1] as Term])],
        -Infinity, d === 0 && carry?.daysSinceNight === 1 ? 0 : 1)
      if (day.kind === 'weekday') row([...c, [off[i]![d]!, 1], [slack(WEIGHTS.onCallOnDayOff, 1), -1]], -Infinity, 1)
    })
    if (calls.length > 0) {
      row([...calls, ...calls.map((_, n): Term => [slack((n + 1) * WEIGHTS.onCallCount, 1), -1])], -Infinity, 0)
    }

    // 連勤の上限: 連続する (上限+1) 日に必ず休みを含める
    const span = p.maxConsecutive + 1
    for (let d = -(carry?.consecutive ?? 0); d + span <= D; d++) {
      // 前月末の当直による初日の明けは、今月では避けられない
      if (d + span === 1 && carry?.daysSinceNight === 1) continue
      const terms: Term[] = []
      for (let t = Math.max(d, 0); t < d + span; t++) terms.push([off[i]![t]!, 1])
      row(terms, 1, Infinity)
    }
    // 月末の当直は翌月の初日が明けになるため、その日も含めて上限に収める
    if (s.canNight && D - p.maxConsecutive >= -(carry?.consecutive ?? 0)) {
      const terms: Term[] = [[night[i]![D - 1]!, -1]]
      for (let t = Math.max(D - p.maxConsecutive, 0); t < D; t++) terms.push([off[i]![t]!, 1])
      row(terms, 0, Infinity)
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
      ...Array.from({ length: p.maxOffCut }, (_, n): Term =>
        [slack(Math.min(WEIGHTS.offUnder + n * WEIGHTS.offUnderStep, 580), 1), 1]),
      [slack(WEIGHTS.offCutOver), 1],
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

    // 見習いの機会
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
      const { need } = k.demand[day.kind]
      const qualified = at((l) => l >= 2), lead = at((l) => l === 3), trainees = at((l) => l === 1)
      row([...qualified, [slack(WEIGHTS.sectionShort), 1],
        [slack(k.absorbsSurplus ? 0 : WEIGHTS.surplus), -1]], need, need)
      if (need > 0 && lead.length > 0) row([...lead, [slack(WEIGHTS.leadShort, 1), 1]], 1, Infinity)
      if (trainees.length > 0) row([...trainees, ...lead.map(([j]): Term => [j, -1])], -Infinity, 0)
    }
    const nights = (test: (i: number) => boolean): Term[] => p.staff.flatMap((_, i): Term[] =>
      night[i]![d] !== null && test(i) ? [[night[i]![d]!, 1]] : [])
    row([...nights(() => true), [slack(WEIGHTS.nightShort), 1]], p.night.need, p.night.need)
    for (const k of p.sections) {
      const need = k.onCall?.need[day.kind] ?? 0
      if (need === 0) continue
      const terms: Term[] = p.staff.flatMap((_, i): Term[] => {
        const j = onCall[i]![d]!.get(k.id)
        return j === undefined ? [] : [[j, 1]]
      })
      terms.push([slack(WEIGHTS.onCallShort), 1])
      const skip = k.onCall!.skipLevel
      if (skip !== null) {
        // covered: 当直者が対応できる夜。オンコールが不要になる
        const covered = slack(0, 1)
        terms.push([covered, need])
        row([[covered, 1], ...nights((i) => (p.staff[i]!.skills[k.id] ?? 0) >= skip).map(([j]): Term => [j, -1])], -Infinity, 0)
      }
      row(terms, need, Infinity)
    }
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
    const i = index.get(r.staffId)!
    const j = off[i]![r.day]!
    const calls = [...onCall[i]![r.day]!.values()]
    if (r.type === 'noNight') {
      for (const c of [night[i]![r.day]!, ...calls]) if (c !== null) cost[c]! += WEIGHTS.noNight
      continue
    }
    // 休み希望の前日の夜は、希望がかなうかどうかによらず空けておく
    if (wantsOff(r.type) && r.day > 0) {
      for (const c of [night[i]![r.day - 1]!, ...onCall[i]![r.day - 1]!.values()]) if (c !== null) fix(c, 0)
    }
    if (r.type === 'off') {
      fix(j, 1)
      for (const c of calls) fix(c, 0)
      continue
    }
    if (r.type === 'offWish') for (const c of calls) cost[c]! += WEIGHTS.onCallOnOffWish
    cost[j]! += r.type === 'offWish' ? -WEIGHTS.offWish : WEIGHTS.workWish
  }
  for (const id of p.nextOff ?? []) {
    const i = index.get(id)!
    for (const c of [night[i]![D - 1]!, ...onCall[i]![D - 1]!.values()]) if (c !== null) fix(c, 0)
  }
  for (const l of p.locks) {
    const i = index.get(l.staffId)!
    for (const [id, j] of work[i]![l.day]!) fix(j, id === l.sectionId ? 1 : 0)
    if (night[i]![l.day] !== null) fix(night[i]![l.day]!, l.night ? 1 : 0)
    for (const [id, j] of onCall[i]![l.day]!) fix(j, id === l.onCall ? 1 : 0)
  }

  return {
    data: {
      numCols: cost.length, numRows: rowLo.length,
      colCost: cost, colLower: lo, colUpper: up, rowLower: rowLo, rowUpper: rowUp,
      integrality: Int32Array.from(int),
      matrix: { format: 'csr', numRows: rowLo.length, numCols: cost.length, starts, indices: idx, values: val },
    },
    workCols: [...work, ...onCall].flatMap((r) => r.flatMap((m) => [...m.values()])),
    shiftCols: [...night.flat().filter((j) => j !== null), ...off.flat()],
    switchCols,
    decode: (x) => p.staff.map((s, i) => p.days.map((_, d): Cell => {
      const on = (j: number | null | undefined) => j != null && x[j]! > 0.5
      const chosen = (m: Map<string, number>) => [...m].find(([, j]) => on(j))?.[0] ?? null
      return {
        sectionId: chosen(work[i]![d]!),
        onCall: chosen(onCall[i]![d]!),
        night: on(night[i]![d]),
        after: d === 0 ? p.carry[s.id]?.daysSinceNight === 1 : on(night[i]![d - 1]),
      }
    })),
  }
}
