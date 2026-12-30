import type { Settings } from '../domain/setup.ts'
import type { Affinity, Level, Plan, Request } from '../domain/types.ts'

export type Role = 'admin' | 'scheduler' | 'staff'

export interface StaffDoc { name: string; order: number; active: boolean }
/** IDはスタッフID */
export interface SkillDoc { levels: Record<string, Level>; canNight: boolean; keepSection: boolean; canOnCall?: boolean }
export type AffinityDoc = Affinity
/** IDは 'main' のみ */
export type SettingsDoc = Settings
/** IDは月（2027-01）。deadline を過ぎるとスタッフは希望を変更できない。PC版は募集をしないので null */
export interface PeriodDoc { deadline: Date | null; offTarget: number }
/** IDは「月_スタッフID」。days のキーは日（1〜31） */
export interface RequestDoc { month: string; staffId: string; days: Record<string, Request['type']> }
/** 作成中のシフト。IDは月。Firestoreは配列の入れ子を保存できないため、スタッフIDごとに持つ */
export interface DraftDoc {
  rows: Record<string, Plan[number]>
  /** 固定した日（0始まり） */
  locks: Record<string, number[]>
  updatedAt: Date
}
/** 公開したシフト。あとで部門や氏名を変えても過去の表が変わらないよう、名前も残す */
export interface ScheduleDoc {
  rows: Record<string, Plan[number]>
  staff: { id: string; name: string }[]
  sections: { id: string; name: string }[]
  updatedAt: Date
}

/** 病院ごとのデータ。Firestore版とPC版で共通 */
export interface Collections {
  staff: StaffDoc
  skills: SkillDoc
  affinities: AffinityDoc
  settings: SettingsDoc
  periods: PeriodDoc
  requests: RequestDoc
  drafts: DraftDoc
  schedules: ScheduleDoc
}
export type CollectionName = keyof Collections
export const COLLECTIONS: CollectionName[] = [
  'staff', 'skills', 'affinities', 'settings', 'periods', 'requests', 'drafts', 'schedules',
]

export type WithId<T> = T & { id: string }

// ここから下は、ログインのあるFirebase版だけで使う
/** mcp: 管理者がAIとの接続を許可しているか */
export interface FacilityDoc { name: string; suspended: boolean; mcp?: boolean }
export interface MemberDoc { uid: string; role: Role; staffId: string | null; name: string; email: string }
export interface InviteDoc { facilityName: string; expiresAt: Date }
export interface JoinRequestDoc { uid: string; name: string; email: string; inviteCode: string }
export interface OwnerInviteDoc { email: string; facilityName: string }
