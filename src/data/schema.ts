import type { Affinity, Level, NightRule, Plan, Request, Section } from '../domain/types.ts'

export type Role = 'admin' | 'scheduler' | 'staff'

export interface StaffDoc { name: string; order: number; active: boolean }
/** IDはスタッフID */
export interface SkillDoc { levels: Record<string, Level>; canNight: boolean; keepSection: boolean }
export type AffinityDoc = Affinity
/** IDは 'main' のみ */
export interface SettingsDoc { sections: Section[]; night: NightRule; maxConsecutive: number }
/** IDは月（2027-01）。deadline を過ぎるとスタッフは希望を変更できない */
export interface PeriodDoc { deadline: Date; offTarget: number }
/** IDは「月_スタッフID」。days のキーは日（1〜31） */
export interface RequestDoc { month: string; staffId: string; days: Record<string, Request['type']> }
/** IDは月。Firestoreは配列の入れ子を保存できないため、スタッフIDごとに持つ */
export interface ScheduleDoc { rows: Record<string, Plan[number]>; updatedAt: Date }

/** 病院ごとのデータ。Firestore版とPC版で共通 */
export interface Collections {
  staff: StaffDoc
  skills: SkillDoc
  affinities: AffinityDoc
  settings: SettingsDoc
  periods: PeriodDoc
  requests: RequestDoc
  drafts: ScheduleDoc
  schedules: ScheduleDoc
}
export type CollectionName = keyof Collections
export const COLLECTIONS: CollectionName[] = [
  'staff', 'skills', 'affinities', 'settings', 'periods', 'requests', 'drafts', 'schedules',
]

export type WithId<T> = T & { id: string }

// ここから下は、ログインのあるFirebase版だけで使う
export interface FacilityDoc { name: string; suspended: boolean }
export interface MemberDoc { uid: string; role: Role; staffId: string | null; name: string; email: string }
export interface InviteDoc { facilityName: string; expiresAt: Date }
export interface JoinRequestDoc { uid: string; name: string; email: string; inviteCode: string }
export interface OwnerInviteDoc { email: string; facilityName: string }
