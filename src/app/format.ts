/** 例: 2027/01/02 20:03 */
export const dateTime = (d: Date) => d.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })
/** 例: 1/7(木) */
export const monthDay = (d: Date) => d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short' })
