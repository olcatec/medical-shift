import type { Day } from './types.ts'

/** 日の番号を月曜始まりの週ごとにまとめる */
export function weeksOf(days: Day[]): number[][] {
  const weeks: number[][] = []
  days.forEach((day, d) => {
    const monday = new Date(`${day.date}T00:00:00Z`).getUTCDay() === 1
    if (d === 0 || monday) weeks.push([])
    weeks.at(-1)!.push(d)
  })
  return weeks
}
