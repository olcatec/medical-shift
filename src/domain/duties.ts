import type { ScheduleDoc } from '../data/schema.ts'
import { daysOfMonth } from './calendar.ts'
import { cellText } from './label.ts'
import type { Cell, Day } from './types.ts'

export interface Duty { day: Day; cell: Cell; text: string }
export interface Duties {
  /** 今日と明日。シフトに入っていない日は null */
  today: Duty | null
  tomorrow: Duty | null
  /** 明日以降で最初の当直とオンコール */
  night: Duty | null
  onCall: Duty | null
}

/** 公開されたシフトから、本人の直近の勤務を取り出す。schedules のキーは月、today は 2027-01-05 の形式 */
export function dutiesOf(schedules: Record<string, ScheduleDoc | null>, staffId: string, today: string): Duties {
  const list = Object.keys(schedules).sort().flatMap((month) => {
    const s = schedules[month], cells = s?.rows[staffId]
    return !s || !cells ? [] : daysOfMonth(month).flatMap((day, i): Duty[] =>
      (cells[i] && day.date >= today ? [{ day, cell: cells[i], text: cellText(cells[i], s.sections).join('・') }] : []))
  })
  const next = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const on = (date: string) => list.find((d) => d.day.date === date) ?? null
  const first = (f: (c: Cell) => boolean) => list.find((d) => d.day.date > today && f(d.cell)) ?? null
  return { today: on(today), tomorrow: on(next), night: first((c) => c.night), onCall: first((c) => c.onCall !== null) }
}
