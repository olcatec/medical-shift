// カレンダーの自動更新（Cloud Functions）。docs/calendar.md を参照
import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import { thisMonth } from '../domain/calendar.ts'
import { calendarFeed } from './feed.ts'

export const calendar = onRequest({ region: 'asia-northeast1', memory: '512MiB', maxInstances: 5, timeoutSeconds: 30, invoker: 'public' }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405)
    res.end()
    return
  }
  const { status, body } = await calendarFeed(getFirestore(), new URL(req.originalUrl, 'https://localhost').pathname, thisMonth())
  res.setHeader('Content-Type', status === 200 ? 'text/calendar; charset=utf-8' : 'text/plain; charset=utf-8')
  res.status(status)
  res.end(body)
})
