// クラウド版のお知らせ（Cloud Functions）。docs/notify.md を参照
import { getFirestore } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { remind, sendNotice, type NotifyDeps } from './send.ts'

const region = 'asia-northeast1'
const deps = (): NotifyDeps => ({
  db: getFirestore(), fetch, origin: process.env.APP_ORIGIN || `https://${process.env.GCLOUD_PROJECT}.web.app`,
  push: async (messages) => (await getMessaging().sendEach(messages)).responses.map((r) => {
    if (r.error) console.error(r.error.code)
    return { ok: r.success, gone: r.error?.code === 'messaging/installation-id-not-registered' }
  }),
})
export const notify = onDocumentCreated({ document: 'facilities/{fid}/notices/{id}', region, maxInstances: 5, timeoutSeconds: 120 },
  (e) => sendNotice(deps(), e.params.fid, e.params.id))
export const notifyDeadline = onSchedule({ schedule: '0 10 * * *', timeZone: 'Asia/Tokyo', region, maxInstances: 1, timeoutSeconds: 120 },
  () => remind(getFirestore(), new Date()))
