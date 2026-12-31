import { isOff } from './check.ts'
import { cellText } from './label.ts'
import { daysOfMonth } from './calendar.ts'
import type { Cell } from './types.ts'

type Named = { id: string; name: string }
export interface Event { date: string; text: string }

const compact = (date: string) => date.replaceAll('-', '')
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** 1人分の予定。休みだけの日は入れない。勤務の時刻は扱っていないので、すべて終日の予定にする */
export const eventsOf = (month: string, cells: Cell[], sections: Named[]): Event[] => daysOfMonth(month).flatMap(({ date }, i) => {
  const c = cells[i]
  if (!c || (isOff(c) && c.onCall === null)) return []
  return [{ date, text: cellText(c, sections).filter((t) => t !== '休み').join('・') }]
})

/** 1行を75バイトまでに区切る。文字の途中では切らない（RFC 5545） */
function fold(line: string): string {
  const out: string[] = []
  let now = '', size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (out.length ? 74 : 75)) { out.push(now); now = ''; size = 0 }
    now += ch
    size += n
  }
  return [...out, now].join('\r\n ')
}
const escape = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')

export interface MonthEvents { events: Event[]; version: number; updatedAt: Date }
/**
 * Googleカレンダーなどが読める形（iCalendar形式）にする。同じ日の予定のIDは、版が変わっても同じにする。
 * feed は、登録用のURLで配るとき。カレンダーの名前と、1時間ごとに読み直してほしいことを伝える
 */
export function toIcs(o: { staffId: string; months: MonthEvents[]; feed?: boolean }): string {
  const stamp = (d: Date) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//medical-shift//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(o.feed ? ['X-WR-CALNAME:シフト', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []),
    ...o.months.flatMap((m) => m.events.flatMap((e) => [
      'BEGIN:VEVENT', `UID:${e.date}_${o.staffId}@medical-shift`, `DTSTAMP:${stamp(m.updatedAt)}`, `SEQUENCE:${m.version}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`,
      `SUMMARY:${escape(e.text)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT'])),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n')
}

/** Googleカレンダーの「予定の作成」画面を、内容を入れた状態で開くURL */
export const googleUrl = (e: Event) =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: e.text, dates: `${compact(e.date)}/${compact(nextDay(e.date))}` })}`
