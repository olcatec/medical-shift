import type { Cell, Request } from './types.ts'

export type RequestType = Request['type']
export const REQUEST_LABEL: Record<RequestType, string> = { off: '休み必須', offWish: 'できれば休み', workWish: '勤務希望', noNight: '当直・オンコール免除' }
export const REQUEST_MARK: Record<RequestType, string> = { off: '×', offWish: '△', workWish: '○', noNight: '免' }

/** 選んだ種類を付ける。すでに同じ種類なら消す */
export function toggleRequest(days: Record<string, RequestType>, day: number, type: RequestType): Record<string, RequestType> {
  const { [day]: now, ...rest } = days
  return now === type ? rest : { ...rest, [day]: type }
}
export const countRequests = (days: Record<string, RequestType>, type: RequestType) =>
  Object.values(days).filter((t) => t === type).length

/** 希望のない日を、すべて当直・オンコール免除にする。空いている日がなければ、免除をすべて外す */
export function toggleNoNight(days: Record<string, RequestType>, length: number): Record<string, RequestType> {
  const all = Array.from({ length }, (_, i) => String(i + 1))
  return all.some((d) => !days[d]) ? { ...Object.fromEntries(all.map((d) => [d, 'noNight'])), ...days }
    : Object.fromEntries(Object.entries(days).filter(([, t]) => t !== 'noNight'))
}

/** 休みの希望。前日の夜に、当直とオンコールを入れない */
export const wantsOff = (type: RequestType) => type === 'off' || type === 'offWish'
/** 夜の当番（当直かオンコール）がある日 */
export const hasDuty = (c: Cell) => c.night || c.onCall !== null

/** 相性の組は向きを区別しない。同じ2人を二重に登録できないよう、IDを決め打ちにする */
export const pairId = (a: string, b: string) => [a, b].sort().join('_')
