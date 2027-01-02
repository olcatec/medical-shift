import type { ScheduleDoc, VersionDoc } from '../data/schema.ts'
import { monthLabel } from './calendar.ts'

/** 施設で使っている連絡手段に貼り付ける案内文 */
export const requestMessage = (month: string, deadline: Date, origin: string) =>
  `${monthLabel(month)}の希望（休み、当直・オンコールの免除など）を入力してください。\n締切: ${deadline.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}\n${origin}/my-requests/${month}`

export function publishedMessage(month: string, p: ScheduleDoc, versions: VersionDoc[], origin: string): string {
  const log = p.changes?.[0], latest = log && log.version === p.version ? log : undefined
  const who = p.staff.filter((s) => latest?.staff[s.id]).map((s) => s.name)
  const note = latest?.note ?? versions.find((v) => v.version === p.version)?.note
  return [`${monthLabel(month)}のシフトを${latest ? '変更' : '公開'}しました${p.version ? `（第${p.version}版）` : ''}。`, note,
    who.length ? `予定が変わった方: ${who.length > 10 ? `${who.length}名` : who.join('、')}` : '', `${origin}/shifts/${month}`].filter(Boolean).join('\n')
}
