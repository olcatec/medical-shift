import type { Request } from './types.ts'

export type RequestType = Request['type']
export const REQUEST_LABEL: Record<RequestType, string> = { off: '休み必須', offWish: 'できれば休み', workWish: '勤務希望' }
export const REQUEST_MARK: Record<RequestType, string> = { off: '×', offWish: '△', workWish: '○' }
const ORDER: (RequestType | undefined)[] = [undefined, 'off', 'offWish', 'workWish']

/** タップするたびに、なし → 休み必須 → できれば休み → 勤務希望 → なし と切り替える */
export function cycleRequest(days: Record<string, RequestType>, day: number): Record<string, RequestType> {
  const { [day]: now, ...rest } = days
  const next = ORDER[(ORDER.indexOf(now) + 1) % ORDER.length]
  return next ? { ...rest, [day]: next } : rest
}
export const countRequests = (days: Record<string, RequestType>, type: RequestType) =>
  Object.values(days).filter((t) => t === type).length

/** 相性の組は向きを区別しない。同じ2人を二重に登録できないよう、IDを決め打ちにする */
export const pairId = (a: string, b: string) => [a, b].sort().join('_')
