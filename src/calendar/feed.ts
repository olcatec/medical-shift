import { FieldPath, type Firestore } from 'firebase-admin/firestore'
import type { CalendarDoc, FacilityDoc, MemberDoc, ScheduleDoc } from '../data/schema.ts'
import { addMonths } from '../domain/calendar.ts'
import { eventsOf, toIcs } from '../domain/ics.ts'

/** 先々月から3か月先まで。範囲を外れた月は、登録したカレンダーから消える */
const PAST = 2, FUTURE = 3
const NOT_FOUND = { status: 404, body: '' }

/**
 * 登録用のURLへの応答。カレンダーのサービスがログインせずに読みに来るため、URLを知っていることだけが条件になる。
 * 返すのは本人の予定だけで、ほかの人の氏名や、希望、公開のメモは含めない
 */
export async function calendarFeed(db: Firestore, path: string, month: string): Promise<{ status: number; body: string }> {
  const token = /^\/calendar\/([A-Za-z0-9]{20})\.ics$/.exec(path)?.[1]
  if (!token) return NOT_FOUND
  const link = (await db.doc(`calendars/${token}`).get()).data() as CalendarDoc | undefined
  if (!link) return NOT_FOUND
  const at = db.doc(`facilities/${link.facilityId}`)
  const [facility, member] = (await db.getAll(at, at.collection('members').doc(link.uid))).map((d) => d!.data()) as [FacilityDoc | undefined, MemberDoc | undefined]
  // 病院から外れた人や、停止中の病院には、空のカレンダーを返す。前の予定がカレンダーに残らないようにするため
  const staffId = facility?.suspended === false ? member?.staffId : null
  if (!staffId) return { status: 200, body: toIcs({ staffId: '', months: [], feed: true }) }
  const found = await at.collection('schedules').orderBy(FieldPath.documentId()).startAt(addMonths(month, -PAST)).endAt(addMonths(month, FUTURE)).get()
  return { status: 200, body: toIcs({ staffId, feed: true, months: found.docs.map((d) => {
    const s = d.data() as Omit<ScheduleDoc, 'updatedAt'> & { updatedAt: { toDate(): Date } }
    return { events: eventsOf(d.id, s.rows[staffId] ?? [], s.sections), version: s.version ?? 0, updatedAt: s.updatedAt.toDate() }
  }) }) }
}
