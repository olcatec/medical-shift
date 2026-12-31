// Cloud Functions の入口。functions/index.js にまとめる。反映するものは scripts/deploy.ts が選ぶ
import { initializeApp } from 'firebase-admin/app'

process.env.TZ = 'Asia/Tokyo' // 今月と締切の表示に使う
initializeApp()
export { calendar } from './calendar/function.ts'
export { mcp } from './mcp/function.ts'
export { notify, notifyDeadline } from './notify/function.ts'
