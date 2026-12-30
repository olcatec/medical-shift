import type { DayKind, Demand, NightRule, Section } from './types.ts'

export const STEPS = [
  'facility', 'sections', 'weekday', 'saturday', 'sunday', 'holiday',
  'night', 'nightDay', 'nightGap', 'nightSkills', 'onCall', 'consecutive', 'offCut', 'staff', 'skills',
] as const
export type StepId = (typeof STEPS)[number]

export interface Settings {
  sections: Section[]
  night: NightRule
  maxConsecutive: number
  /** 人手不足のとき、公休を1人あたり何日まで減らしてよいか。省略時は2 */
  maxOffCut?: number
  /** 初期設定の途中の質問。null は完了 */
  setupStep: StepId | null
}

export const KINDS: DayKind[] = ['weekday', 'saturday', 'sunday', 'holiday']
export const KIND_LABEL: Record<DayKind, string> = { weekday: '平日', saturday: '土曜', sunday: '日曜', holiday: '祝日' }

/** 臨床工学技士の部門の候補。他職種に広げるときは、ここを差し替える */
export const CATALOG = [
  { id: 'dialysis', name: '透析' }, { id: 'or', name: '手術室' }, { id: 'cpb', name: '人工心肺' },
  { id: 'cath', name: '心カテ' }, { id: 'icu', name: 'ICU・呼吸器' }, { id: 'me', name: '機器管理' },
  { id: 'endoscopy', name: '内視鏡' }, { id: 'device', name: '不整脈デバイス' },
]

type Preset = { label: string; night: number; sections: Record<string, Partial<Record<DayKind, [number, number]>>> }
/** 数字は [必要人数, うちリーダー]。あくまで出発点で、続く質問で直してもらう */
export const PRESETS: Record<string, Preset> = {
  general: { label: '総合病院', night: 1, sections: {
    dialysis: { weekday: [4, 1], saturday: [4, 1], holiday: [4, 1] }, or: { weekday: [3, 1] }, cpb: { weekday: [2, 1] },
    cath: { weekday: [2, 1] }, icu: { weekday: [1, 0], saturday: [1, 0], sunday: [1, 0], holiday: [1, 0] }, me: { weekday: [1, 0] },
  } },
  clinic: { label: '透析クリニック', night: 0, sections: {
    dialysis: { weekday: [4, 1], saturday: [4, 1], holiday: [4, 1] }, me: { weekday: [1, 0] },
  } },
  cardiac: { label: '循環器・心臓血管系', night: 1, sections: {
    cpb: { weekday: [2, 1] }, cath: { weekday: [3, 1] }, device: { weekday: [1, 0] },
    icu: { weekday: [1, 0], saturday: [1, 0], sunday: [1, 0], holiday: [1, 0] }, me: { weekday: [1, 0] },
  } },
  other: { label: 'その他（部門を自分で選ぶ）', night: 0, sections: {} },
}

export function newSection(id: string, name: string, demand: Partial<Record<DayKind, [number, number]>> = {}): Section {
  const of = (k: DayKind): Demand => ({ need: demand[k]?.[0] ?? 0, leaders: demand[k]?.[1] ?? 0 })
  return {
    id, name, absorbsSurplus: id === 'me',
    demand: { weekday: of('weekday'), saturday: of('saturday'), sunday: of('sunday'), holiday: of('holiday') },
  }
}

export const defaultSettings = (): Settings => ({
  sections: [], night: { need: 0, includesDay: true, minGap: 4, skills: [] }, maxConsecutive: 5, maxOffCut: 2, setupStep: 'facility',
})

export function applyPreset(s: Settings, id: string): Settings {
  const preset = PRESETS[id]!
  return {
    ...s,
    sections: CATALOG.filter((c) => preset.sections[c.id]).map((c) => newSection(c.id, c.name, preset.sections[c.id])),
    night: { ...s.night, need: preset.night, skills: [] },
  }
}

/** 部門の増減に合わせて、なくなった部門への参照を消す */
export function withSections(s: Settings, sections: Section[]): Settings {
  const ids = new Set(sections.map((k) => k.id))
  return { ...s, sections, night: { ...s.night, skills: s.night.skills.filter((r) => ids.has(r.sectionId)) } }
}

/** この設定で尋ねる質問。当直がなければ、当直に関する質問は省く */
export const pathOf = (s: Settings): StepId[] =>
  STEPS.filter((id) => s.night.need > 0 || !['nightDay', 'nightGap', 'nightSkills'].includes(id))

/** 答えを変えると、続く質問にも影響するもの */
const RESTARTS: StepId[] = ['facility', 'sections', 'night']

/** step に答えた後の質問。前の答えを直しただけなら、元の位置へ戻る */
export function stepAfter(s: Settings, step: StepId): StepId | null {
  const path = pathOf(s)
  const next = path[path.indexOf(step) + 1] ?? null
  if (RESTARTS.includes(step)) return next
  const resume = s.setupStep === null ? null : path.includes(s.setupStep) ? s.setupStep : next
  if (resume === null) return null
  return path.indexOf(resume) > path.indexOf(step) ? resume : next
}

export function demandSummary(s: Settings, kind: DayKind): string {
  const open = s.sections.filter((k) => k.demand[kind].need > 0)
  if (open.length === 0) return '動く部門はない'
  return open.map((k) => {
    const { need, leaders } = k.demand[kind]
    return `${k.name} ${need}名${leaders ? `（リーダー${leaders}）` : ''}`
  }).join('、')
}

export const SKIP_LABEL = { always: '常に置く', 2: '当直者に独り立ち以上がいれば置かない', 3: '当直者にリーダーがいれば置かない' }
export const hasOnCall = (s: Settings) => s.sections.some((k) => k.onCall && KINDS.some((d) => k.onCall!.need[d] > 0))

export function answerOf(s: Settings, step: StepId, staffCount: number): string {
  const name = (id: string) => s.sections.find((k) => k.id === id)?.name ?? ''
  switch (step) {
    case 'facility': return '回答済み'
    case 'sections': return s.sections.map((k) => k.name).join('、')
    case 'weekday': case 'saturday': case 'sunday': case 'holiday': return demandSummary(s, step)
    case 'night': return s.night.need ? `毎日 ${s.night.need}名` : '当直はない'
    case 'nightDay': return s.night.includesDay ? '日勤に続けて当直に入る' : '日中は勤務しない'
    case 'nightGap': return `最短で${s.night.minGap}日後`
    case 'nightSkills': return s.night.skills.map((r) => `${name(r.sectionId)} ${r.count}名`).join('、') || '条件なし'
    case 'consecutive': return `${s.maxConsecutive}日まで`
    case 'onCall': return s.sections.filter((k) => k.onCall && KINDS.some((d) => k.onCall!.need[d] > 0))
      .map((k) => `${k.name}（${KINDS.filter((d) => k.onCall!.need[d] > 0).map((d) => `${KIND_LABEL[d]}${k.onCall!.need[d]}名`).join('・')}）`)
      .join('、') || 'オンコールはない'
    case 'offCut': return s.maxOffCut ? `1人あたり${s.maxOffCut}日まで` : '減らさない'
    case 'staff': return `${staffCount}名`
    case 'skills': return '入力済み'
  }
}
