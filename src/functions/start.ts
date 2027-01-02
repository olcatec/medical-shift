import { initializeApp } from 'firebase-admin/app'

process.env.TZ = 'Asia/Tokyo' // 今月と締切の表示に使う
initializeApp()
