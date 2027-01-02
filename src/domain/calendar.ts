import type { Day, DayKind } from './types.ts'

const utc = (date: string) => new Date(`${date}T00:00:00Z`)
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
/** 0: 日曜 〜 6: 土曜 */
export const dayOfWeek = (date: string) => utc(date).getUTCDay()

/** 日の番号を月曜始まりの週ごとにまとめる */
export function weeksOf(days: Day[]): number[][] {
  const weeks: number[][] = []
  days.forEach((day, d) => {
    if (d === 0 || dayOfWeek(day.date) === 1) weeks.push([])
    weeks.at(-1)!.push(d)
  })
  return weeks
}

const holidayCache = new Map<number, Map<string, string>>()

/** 国民の祝日と休日。現行の祝日法に基づく計算で、2022年以降に対応する */
export function holidaysOf(year: number): Map<string, string> {
  const cached = holidayCache.get(year)
  if (cached) return cached
  const nthMonday = (m: number, n: number) => 1 + ((8 - dayOfWeek(iso(year, m, 1))) % 7) + (n - 1) * 7
  // 春分・秋分は、2099年まで有効な近似式で求める（正式には前年2月に官報で公表される）
  const equinox = (base: number) => Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4))
  const base: [number, number, string][] = [
    [1, 1, '元日'], [1, nthMonday(1, 2), '成人の日'], [2, 11, '建国記念の日'], [2, 23, '天皇誕生日'],
    [3, equinox(20.8431), '春分の日'], [4, 29, '昭和の日'], [5, 3, '憲法記念日'], [5, 4, 'みどりの日'],
    [5, 5, 'こどもの日'], [7, nthMonday(7, 3), '海の日'], [8, 11, '山の日'], [9, nthMonday(9, 3), '敬老の日'],
    [9, equinox(23.2488), '秋分の日'], [10, nthMonday(10, 2), 'スポーツの日'], [11, 3, '文化の日'], [11, 23, '勤労感謝の日'],
  ]
  const days = new Map(base.map(([m, d, name]) => [iso(year, m, d), name]))
  const shift = (date: string, n: number) => new Date(utc(date).getTime() + n * 86_400_000).toISOString().slice(0, 10)
  const legal = [...days.keys()]
  // 振替休日: 日曜と重なったら、その後の最初の平日
  for (const date of legal) {
    if (dayOfWeek(date) !== 0) continue
    let next = shift(date, 1)
    while (days.has(next)) next = shift(next, 1)
    days.set(next, '振替休日')
  }
  // 国民の休日: 前後を祝日に挟まれた日
  for (const date of legal) {
    const between = shift(date, 1)
    if (!days.has(between) && legal.includes(shift(date, 2))) days.set(between, '国民の休日')
  }
  holidayCache.set(year, days)
  return days
}

export function dayKind(date: string): DayKind {
  const dow = dayOfWeek(date)
  if (dow === 0) return 'sunday'
  if (holidaysOf(Number(date.slice(0, 4))).has(date)) return 'holiday'
  return dow === 6 ? 'saturday' : 'weekday'
}

/** month は 2027-01 の形式 */
export function daysOfMonth(month: string): Day[] {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length }, (_, i) => {
    const date = iso(y, m, i + 1)
    return { date, kind: dayKind(date) }
  })
}
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return iso(y, m + n, 1).slice(0, 7)
}
export const monthLabel = (month: string) => `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`
/** 端末の日付での今月 */
export const thisMonth = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonth = (v: string) => MONTH.test(v)
/** 例: dateIn('2027-01', 5) は 2027-01-05 */
export const dateIn = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
export const weekday = (date: string) => WEEKDAYS[dayOfWeek(date)]!
/** 祝日でなければ undefined */
export const holidayName = (date: string) => holidaysOf(Number(date.slice(0, 4))).get(date)
