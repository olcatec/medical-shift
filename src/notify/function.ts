// クラウド版のお知らせ（Cloud Functions）。docs/notify.md を参照
import { getMessaging } from 'firebase-admin/messaging'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { DATABASE, openDatabase, ORIGIN } from '../functions/env.ts'
import { remind, sendNotice, type NotifyDeps } from './send.ts'

const region = 'asia-northeast1'
const deps = (): NotifyDeps => ({
  db: openDatabase(), fetch, origin: ORIGIN,
  push: async (messages) => (await getMessaging().sendEach(messages)).responses.map((r) => {
    if (r.error) console.error(r.error.code)
    return { ok: r.success, gone: r.error?.code === 'messaging/installation-id-not-registered' }
  }),
})
export const notify = onDocumentCreated({ document: 'facilities/{fid}/notices/{id}', database: DATABASE, region, maxInstances: 5, timeoutSeconds: 120 },
  (e) => sendNotice(deps(), e.params.fid, e.params.id))
export const notifyDeadline = onSchedule({ schedule: '0 10 * * *', timeZone: 'Asia/Tokyo', region, maxInstances: 1, timeoutSeconds: 120 },
  () => remind(openDatabase(), new Date()))
