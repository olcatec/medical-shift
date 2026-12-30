/** 0: 担当なし / 1: 見習い / 2: 1人で業務ができる（当直にいればオンコールが不要） / 3: 責任者 */
export type Level = 0 | 1 | 2 | 3
export type DayKind = 'weekday' | 'saturday' | 'sunday' | 'holiday'

export interface Day {
  date: string
  kind: DayKind
}

export interface Demand {
  /** 1人で業務ができる人（レベル2以上）の必要人数。見習いは数えない。1名以上なら、うち1人は必ず責任者にする */
  need: number
}

export interface OnCall {
  need: Record<DayKind, number>
  /** 当直者にこのレベル以上の人がいる夜は、オンコールを置かない。null は常に置く */
  skipLevel: 2 | 3 | null
}

export interface Section {
  id: string
  name: string
  demand: Record<DayKind, Demand>
  /** 余った人員の受け皿にする部門（機器管理など） */
  absorbsSurplus?: boolean
  /** 夜間・休日の自宅待機。省略はなし */
  onCall?: OnCall
}

export interface Staff {
  id: string
  name: string
  skills: Record<string, Level>
  canNight: boolean
  canOnCall: boolean
  /** true: 同じ週はできるだけ同じ部門を続ける */
  keepSection?: boolean
}

export interface NightRule {
  need: number
  /** true: 平日は日勤に続けて当直に入る。false: 当直日の日中は勤務しない */
  includesDay: boolean
  /** 次の当直は最短で何日後か（3 = 1日の次は4日以降） */
  minGap: number
  /** 当直者のうち、指定部門のレベルを満たす人が何名必要か */
  skills: { sectionId: string; minLevel: Level; count: number }[]
}

export interface Request {
  staffId: string
  day: number
  /** off: 必須の休み / offWish: できれば休み / workWish: 勤務希望 / noNight: 当直とオンコールの免除（日勤はできる） */
  type: 'off' | 'offWish' | 'workWish' | 'noNight'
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
  /** オンコールを担当する部門。休みの日にも付くことがある */
  onCall: string | null
}

export interface Lock {
  staffId: string
  day: number
  sectionId: string | null
  night: boolean
  onCall: string | null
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
  /** 人手不足のとき、公休を1人あたり何日まで減らしてよいか */
  maxOffCut: number
  requests: Request[]
  /** 翌月の初日に休みを希望している人。末日の夜に、当直とオンコールを入れない */
  nextOff?: string[]
  affinities: Affinity[]
  locks: Lock[]
  carry: Record<string, Carry>
}

/** plan[スタッフの順番][日の順番] */
export type Plan = Cell[][]
