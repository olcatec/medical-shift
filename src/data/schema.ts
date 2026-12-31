import type { Settings } from '../domain/setup.ts'
import type { Affinity, Level, Plan, Request } from '../domain/types.ts'
import type { ChangeLog, Snapshot } from '../domain/versions.ts'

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
/** 公開中のシフト。IDは月 */
export interface ScheduleDoc extends Snapshot {
  updatedAt: Date
  /** 版の番号。版の管理を始める前に公開したものにはない */
  version?: number
  /** 最近の変更。新しい順 */
  changes?: ChangeLog[]
}
/** 公開した版の控え。IDは「月_番号」（2027-01_003）。公開するたびに1つ増え、あとから変えない */
export interface VersionDoc extends Snapshot {
  month: string
  version: number
  publishedAt: Date
  /** 公開した人の氏名。PC版では空 */
  publishedBy: string
  note: string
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
  versions: VersionDoc
}
export type CollectionName = keyof Collections
export const COLLECTIONS: CollectionName[] = [
  'staff', 'skills', 'affinities', 'settings', 'periods', 'requests', 'drafts', 'schedules', 'versions',
]

export type WithId<T> = T & { id: string }

// ここから下は、ログインのあるFirebase版だけで使う
/** mcp: 管理者がAIとの接続を許可しているか */
export interface FacilityDoc { name: string; suspended: boolean; mcp?: boolean }
export interface MemberDoc { uid: string; role: Role; staffId: string | null; name: string; email: string }
export interface InviteDoc { facilityName: string; expiresAt: Date }
/** email は確認済みのもの。メールアドレスのないアカウントでは空 */
export interface JoinRequestDoc { uid: string; name: string; email: string; inviteCode: string }
/** お知らせを受け取る端末。IDは Firebase の登録番号。病院ではなく、使う人に結び付ける */
export interface DeviceDoc { uid: string; updatedAt: Date }
/** 予定をカレンダーに登録するURL。IDがURLの秘密の部分になる */
export interface CalendarDoc { uid: string; facilityId: string; createdAt: Date }
/** お知らせを送る合図。作るとサーバーが送り、結果を書き込む */
export interface NoticeDoc {
  type: 'published' | 'opened' | 'remind' | 'test'
  /** test では空 */
  month: string
  version: number | null
  createdAt: Date
  startedAt?: Date
  result?: NoticeResult
}
/** 送った端末の数と、チャットごとの失敗の理由（成功なら空） */
export interface NoticeResult { sent: number; failed: number; error?: string; chats: { name: string; error: string }[] }
/** 最初の管理者の招待。code と claimedBy は、登録のときに本人が書き込む */
export interface OwnerInviteDoc { email: string; facilityName: string; codeHash: string; code?: string; claimedBy?: string }
