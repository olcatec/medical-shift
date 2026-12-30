import type { Affinity, Day, DayKind, Level, Problem, Request, Section, Staff } from '../domain/types.ts'

export interface DemoOptions {
  seed?: number
  includesDay?: boolean
  /** 平日の透析の必要人数。大きくすると人手不足の月になる */
  dialysis?: number
  /** 心カテと人工心肺に1名ずつオンコールを置く */
  onCall?: boolean
}

/** 再現できる乱数（mulberry32） */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HOLIDAYS = new Set(['2027-01-01', '2027-01-11'])

/** 30名・6部門・日勤＋当直2名の架空データ（2027年1月） */
export function demoProblem(o: DemoOptions = {}): Problem {
  const { seed = 1, includesDay = true, dialysis = includesDay ? 6 : 4 } = o
  const { onCall = false } = o
  const rand = rng(seed)
  const pick = (n: number) => Math.floor(rand() * n)

  const days: Day[] = Array.from({ length: 31 }, (_, i) => {
    const date = `2027-01-${String(i + 1).padStart(2, '0')}`
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
    const kind: DayKind = HOLIDAYS.has(date) ? 'holiday' : dow === 0 ? 'sunday' : dow === 6 ? 'saturday' : 'weekday'
    return { date, kind }
  })
  const section = (
    id: string, name: string, weekday: [number, number], saturday: [number, number],
    holiday: [number, number], sunday: [number, number], absorbsSurplus = false,
  ): Section => {
    const f = ([need, leaders]: [number, number]) => ({ need, leaders })
    const everyday = { weekday: 1, saturday: 1, sunday: 1, holiday: 1 }
    return { id, name, absorbsSurplus,
      ...(onCall && (id === 'cath' || id === 'cpb') ? { onCall: { need: everyday, skipLevel: 2 as const } } : {}),
      demand: { weekday: f(weekday), saturday: f(saturday), holiday: f(holiday), sunday: f(sunday) } }
  }
  const sections = [
    section('dialysis', '透析', [dialysis, 1], [5, 1], [5, 1], [0, 0]),
    section('or', '手術室', [5, 1], [0, 0], [0, 0], [0, 0]),
    section('cpb', '人工心肺', [2, 1], [0, 0], [0, 0], [0, 0]),
    section('cath', '心カテ', [4, 1], [0, 0], [0, 0], [0, 0]),
    section('icu', 'ICU・呼吸器', [2, 1], [1, 0], [1, 0], [1, 0]),
    section('me', '機器管理', [2, 0], [1, 0], [0, 0], [0, 0], true),
  ]

  // ベテラン9名・中堅14名・若手7名
  const staff: Staff[] = Array.from({ length: 30 }, (_, i) => {
    const r = () => rand()
    const level = (id: string): Level => {
      const hard = id === 'cpb'
      if (i < 9) return r() < (hard ? 0.45 : 0.65) ? 3 : r() < 0.8 ? 2 : 0
      if (i < 23) return r() < (hard ? 0.25 : 0.62) ? 2 : r() < 0.45 ? 1 : 0
      return id === 'dialysis' || id === 'me' ? (r() < 0.6 ? 2 : 1) : r() < 0.4 ? 1 : 0
    }
    const skills = Object.fromEntries(sections.map((k) => [k.id, level(k.id)]))
    if (i < 23 && Math.max(...Object.values(skills)) < 2) skills.dialysis = 2
    return { id: `s${i + 1}`, name: `スタッフ${String(i + 1).padStart(2, '0')}`, skills, canNight: i < 26, canOnCall: i < 23, keepSection: i % 3 === 0 }
  })

  const requests: Request[] = []
  for (const s of staff) {
    const used = new Set<number>()
    const add = (type: Request['type'], n: number) => {
      while (n > 0) {
        const day = pick(days.length)
        if (used.has(day)) continue
        used.add(day); n--
        requests.push({ staffId: s.id, day, type })
      }
    }
    add('off', pick(4))
    add('offWish', pick(4))
    if (rand() < 0.2) add('workWish', 1)
  }

  const affinities: Affinity[] = []
  while (affinities.length < 10) {
    const a = `s${pick(26) + 1}`, b = `s${pick(26) + 1}`
    if (a === b || affinities.some((f) => [f.a, f.b].includes(a) && [f.a, f.b].includes(b))) continue
    affinities.push({ a, b, strength: affinities.length < 4 ? 'strong' : 'avoid' })
  }

  const carry: Problem['carry'] = {}
  staff.forEach((s, i) => {
    // 前月末の当直者2名は初日が明け
    carry[s.id] = i === 3 || i === 15 ? { consecutive: 3, daysSinceNight: 1 }
      : { consecutive: pick(4), daysSinceNight: null }
  })

  // 明けの日に必須の休みは取れないので、初日が明けの人の希望を除く
  const possible = requests.filter((r) => !(r.day === 0 && carry[r.staffId]?.daysSinceNight === 1))

  return {
    days, staff, sections, requests: possible, affinities, carry, locks: [],
    night: { need: 2, includesDay, minGap: 4, skills: [
      { sectionId: 'cath', minLevel: 2, count: 1 }, { sectionId: 'icu', minLevel: 2, count: 1 }] },
    maxConsecutive: 5,
    maxOffCut: 2,
    offTarget: days.filter((d) => d.kind !== 'weekday').length,
  }
}
