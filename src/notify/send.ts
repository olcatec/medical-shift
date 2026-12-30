import type { Firestore } from 'firebase-admin/firestore'
import type { FidMessage } from 'firebase-admin/messaging'
import type { MemberDoc, NoticeDoc, NoticeResult, PeriodDoc, ScheduleDoc, StaffDoc } from '../data/schema.ts'
import { monthLabel } from '../domain/calendar.ts'
import { HOOK_LABEL, hookBody, hookKind, MAX_HOOKS, type Hook } from './hooks.ts'

export interface NotifyDeps {
  db: Firestore
  /** 端末への通知。登録番号ごとに、届けられたか、登録が切れているかを返す */
  push(messages: FidMessage[]): Promise<{ ok: boolean; gone: boolean }[]>
  fetch: typeof fetch
  /** アプリのURL */
  origin: string
}
interface Message { path: string; /** チャット向け */ text: string; /** スタッフIDごとの、端末向けの文 */ staff: Map<string, string> }

/** 1人が受け取れる端末の数。登録を大量に作って、ほかの人への送信を妨げられないようにする */
const MAX_DEVICES = 10
const chunks = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))
const dayLabel = (d: Date) => d.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'Asia/Tokyo' })

/**
 * だれに何を知らせるかを決める。知らせる必要がなければ null。
 * 端末の待ち受け画面やチャットに出るため、氏名、希望の中身、公開のメモは入れない
 */
async function compose(db: Firestore, fid: string, n: NoticeDoc): Promise<Message | null> {
  const at = (path: string) => db.doc(`facilities/${fid}/${path}`).get()
  if (n.type === 'test') return { path: '/', text: 'シフト作成からのお知らせのテストです。', staff: new Map() }
  const label = monthLabel(n.month)
  if (n.type === 'published') {
    const schedule = (await at(`schedules/${n.month}`)).data() as ScheduleDoc | undefined
    if (!schedule) return null // すぐに公開を取り消した
    const log = schedule.changes?.find((c) => c.version === n.version)
    if (!log && schedule.version !== n.version) return null // 公開していない版
    const staff = log ? Object.entries(log.staff).map(([id, days]): [string, string] => [id, `${label}のあなたの予定が${days.length}日変わりました`])
      : Object.keys(schedule.rows).map((id): [string, string] => [id, `${label}のシフトが公開されました`])
    return { path: `/shifts/${n.month}`, staff: new Map(staff),
      text: `${label}のシフトを${log ? `変更しました（第${n.version}版、予定が変わる人${staff.length}名）` : '公開しました'}。` }
  }
  const [period, staff] = await Promise.all([at(`periods/${n.month}`), db.collection(`facilities/${fid}/staff`).get()])
  const deadline = (period.data() as { deadline: { toDate(): Date } | null } | undefined)?.deadline?.toDate()
  if (!deadline) return null
  const active = staff.docs.filter((d) => (d.data() as StaffDoc).active).map((d) => d.id)
  const path = `/my-requests/${n.month}`
  if (n.type === 'opened') {
    return { path, text: `${label}の希望の募集を始めました。締切は${dayLabel(deadline)}です。`,
      staff: new Map(active.map((id) => [id, `${label}の希望を入力してください。締切は${dayLabel(deadline)}です`])) }
  }
  const done = await db.collection(`facilities/${fid}/requests`).where('month', '==', n.month).select().get()
  const ids = new Set(done.docs.map((d) => d.id)), waiting = active.filter((id) => !ids.has(`${n.month}_${id}`))
  if (!waiting.length) return null
  return { path, text: `${label}の希望の締切は${dayLabel(deadline)}です（未提出${waiting.length}名）。`,
    staff: new Map(waiting.map((id) => [id, `${label}の希望がまだ提出されていません。締切は${dayLabel(deadline)}です`])) }
}

async function toDevices({ db, push }: NotifyDeps, fid: string, m: Message) {
  if (!m.staff.size) return { sent: 0, failed: 0 }
  const members = (await db.collection(`facilities/${fid}/members`).get()).docs.map((d) => d.data() as MemberDoc)
  const text = new Map(members.flatMap((x) => (x.staffId && m.staff.has(x.staffId) ? [[x.uid, m.staff.get(x.staffId)!]] : [])))
  const found = await Promise.all([...text.keys()].map((uid) =>
    db.collection('devices').where('uid', '==', uid).orderBy('updatedAt', 'desc').limit(MAX_DEVICES).get()))
  const devices = found.flatMap((s) => s.docs)
  let sent = 0
  for (const part of chunks(devices, 500)) {
    const results = await push(part.map((d) => ({
      fid: d.id, data: { title: 'シフト作成', body: text.get(d.get('uid'))!, path: m.path }, webpush: { headers: { Urgency: 'high', TTL: '86400' } } })))
    sent += results.filter((r) => r.ok).length
    await Promise.all(results.map((r, i) => (r.gone ? part[i]!.ref.delete() : null)))
  }
  return { sent, failed: devices.length - sent }
}

async function toChats({ db, fetch, origin }: NotifyDeps, fid: string, m: Message): Promise<NoticeResult['chats']> {
  const hooks = ((await db.doc(`facilities/${fid}/private/notify`).get()).data()?.hooks ?? []) as Hook[]
  return Promise.all(hooks.slice(0, MAX_HOOKS).map(async ({ url }) => {
    const kind = hookKind(String(url))
    if (!kind) return { name: '不明な投稿先', error: '投稿先のURLが正しくありません' }
    try {
      // 転送先へは接続しない。許していない相手へ送られるのを防ぐ
      const res = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(hookBody(kind, m.text, `${origin}${m.path}`)) })
      return { name: HOOK_LABEL[kind], error: res.ok ? '' : `投稿できませんでした（${res.status}）` }
    } catch {
      return { name: HOOK_LABEL[kind], error: '接続できませんでした' } // 例外の文にはURL（秘密の値）が入ることがある
    }
  }))
}

/** 1件のお知らせを送り、結果を残す。同じ合図が2回届いても、送るのは1回だけにする */
export async function sendNotice(deps: NotifyDeps, fid: string, id: string) {
  const ref = deps.db.doc(`facilities/${fid}/notices/${id}`)
  const notice = await deps.db.runTransaction(async (t) => {
    const n = (await t.get(ref)).data() as NoticeDoc | undefined
    if (!n || n.startedAt) return null
    t.update(ref, { startedAt: new Date() })
    return n
  })
  if (!notice) return
  const facility = await deps.db.doc(`facilities/${fid}`).get()
  const message = facility.exists && facility.get('suspended') === false ? await compose(deps.db, fid, notice) : null
  if (!message) return void await ref.update({ result: { sent: 0, failed: 0, chats: [] } satisfies NoticeResult })
  const [devices, chats] = await Promise.all([
    toDevices(deps, fid, message).catch((e) => { console.error(e); return { sent: 0, failed: 0, error: '端末へ送れませんでした' } }), toChats(deps, fid, message)])
  await ref.update({ result: { ...devices, chats } satisfies NoticeResult })
}

/** 締切の前日に、まだ出していない人へ知らせる。1日1回動かす */
export async function remind(db: Firestore, now: Date) {
  const day = 86_400_000
  const periods = await db.collectionGroup('periods').where('deadline', '>', new Date(now.getTime() + day)).where('deadline', '<=', new Date(now.getTime() + 2 * day)).get()
  const results = await Promise.allSettled(periods.docs.filter((d) => /^\d{4}-(0[1-9]|1[0-2])$/.test(d.id)).map(async (d) => {
    const facility = d.ref.parent.parent!, deadline = (d.data() as unknown as Record<keyof PeriodDoc, { toMillis(): number }>).deadline
    const notice: NoticeDoc = { type: 'remind', month: d.id, version: null, createdAt: now }
    await facility.collection('notices').doc(`remind_${d.id}_${deadline.toMillis()}`).create(notice)
      .catch((e) => { if (e?.code !== 6) throw e }) // 6: すでにある（同じ締切では1回だけ）
  }))
  // 1つの病院で失敗しても、ほかの病院には送る
  for (const r of results) if (r.status === 'rejected') console.error(r.reason)
}
