/** 0: 未経験 / 1: 研修中 / 2: 独り立ち / 3: リーダー・指導可 */
export type Level = 0 | 1 | 2 | 3
export type DayKind = 'weekday' | 'saturday' | 'sunday' | 'holiday'

export interface Day {
  date: string
  kind: DayKind
}

export interface Demand {
  /** 独り立ち（レベル2以上）の必要人数。研修中は数えない */
  need: number
  /** need のうちレベル3が必要な人数 */
  leaders: number
}

export interface Section {
  id: string
  name: string
  demand: Record<DayKind, Demand>
  /** 余った人員の受け皿にする部門（機器管理など） */
  absorbsSurplus?: boolean
}

export interface Staff {
  id: string
  name: string
  skills: Record<string, Level>
  canNight: boolean
  /** true: 同じ週はできるだけ同じ部門を続ける */
  keepSection?: boolean
}

export interface NightRule {
  need: number
  /** true: 平日は日勤に続けて当直に入る。false: 当直日の日中は勤務しない */
  includesDay: boolean
  /** 当直から次の当直まで最低何日あけるか（3 = 1日の次は4日以降） */
  minGap: number
  /** 当直者のうち、指定部門のレベルを満たす人が何名必要か */
  skills: { sectionId: string; minLevel: Level; count: number }[]
}

export interface Request {
  staffId: string
  day: number
  /** off: 必須の休み / offWish: できれば休み / workWish: 勤務希望 */
  type: 'off' | 'offWish' | 'workWish'
}

export interface Affinity {
  a: string
  b: string
  strength: 'avoid' | 'strong'
}

/** 1人1日の割り当て。すべて空なら休み */
export interface Cell {
  sectionId: string | null
  night: boolean
  /** 当直明け */
  after: boolean
}

export interface Lock {
  staffId: string
  day: number
  sectionId: string | null
  night: boolean
}

/** 前月からの引き継ぎ */
export interface Carry {
  /** 前月末時点の連続勤務日数（明けを含む） */
  consecutive: number
  /** 初日から見て最後の当直が何日前か（1 = 前日 → 初日は明け） */
  daysSinceNight: number | null
}

export interface Problem {
  days: Day[]
  staff: Staff[]
  sections: Section[]
  night: NightRule
  /** 連勤の上限。明けも勤務に数える */
  maxConsecutive: number
  /** 1人あたりの公休数。人手不足のときは必要人数を優先し、これより減ることがある */
  offTarget: number
  requests: Request[]
  affinities: Affinity[]
  locks: Lock[]
  carry: Record<string, Carry>
}

/** plan[スタッフの順番][日の順番] */
export type Plan = Cell[][]
