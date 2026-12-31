import { randomUUID } from 'node:crypto'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import type { FidMessage } from 'firebase-admin/messaging'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoticeDoc } from '../../src/data/schema.ts'
import { remind, sendNotice } from '../../src/notify/send.ts'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18180'
const admin = initializeApp({ projectId: 'demo-notify' }, 'notify-test')
const db = getFirestore(admin)
afterAll(() => deleteApp(admin))

const SLACK = 'https://hooks.slack.com/services/T/B/secret', DEADLINE = new Date('2027-01-10T14:59:59Z')
let fid = ''
const f = (path: string) => db.doc(`facilities/${fid}/${path}`)
const device = (n: string) => `${n}-${fid}`
/** s1〜s3 はスタッフ、admin は表に入らない管理者。端末は s1 が2台、s2 と admin が1台 */
beforeEach(async () => {
  fid = `notify-${randomUUID()}`
  const batch = db.batch()
  batch.set(db.doc(`facilities/${fid}`), { name: '通知病院', suspended: false })
  for (const s of ['s1', 's2', 's3']) {
    batch.set(f(`staff/${s}`), { name: `技士 ${s}`, order: 0, active: true })
    batch.set(f(`members/u-${s}`), { uid: device(s), role: 'staff', staffId: s, name: `技士 ${s}`, email: '' })
  }
  batch.set(f('members/admin'), { uid: device('admin'), role: 'admin', staffId: null, name: '管理者', email: '' })
  for (const [id, who] of [['d1a', 's1'], ['d1b', 's1'], ['d2', 's2'], ['dx', 'admin']] as const) batch.set(db.doc(`devices/${device(id)}`), { uid: device(who), updatedAt: new Date() })
  batch.set(f('periods/2027-02'), { deadline: DEADLINE, offTarget: 9 })
  await batch.commit()
})

const sent: FidMessage[] = []
const push = vi.fn(async (m: FidMessage[]) => { sent.push(...m); return m.map((x) => ({ ok: x.fid !== device('d1b'), gone: x.fid === device('d1b') })) })
const post = vi.fn(async (_url: any, _init?: RequestInit) => new Response('ok'))
async function run(notice: Partial<NoticeDoc>, id = 'n') {
  sent.length = 0
  push.mockClear()
  post.mockClear()
  await f(`notices/${id}`).set({ month: '2027-02', version: null, createdAt: new Date(), ...notice })
  await sendNotice({ db, push, fetch: post as typeof fetch, origin: 'https://shift.example' }, fid, id)
  return (await f(`notices/${id}`).get()).data() as NoticeDoc
}
const publish = (version: number, changes: object[] = []) => f('schedules/2027-02').set({ rows: { s1: [], s2: [], s3: [] }, staff: [], sections: [], updatedAt: new Date(), version, changes })
const to = () => sent.map((m) => m.fid.replace(`-${fid}`, '')).sort()

describe('お知らせ', () => {
  it('最初の公開は、表に載っている全員の端末へ送り、使えない登録を消す', async () => {
    await publish(1)
    expect((await run({ type: 'published', version: 1 })).result).toEqual({ sent: 2, failed: 1, chats: [] })
    expect(to()).toEqual(['d1a', 'd1b', 'd2'])
    expect(sent[0]!.data).toEqual({ title: 'シフト作成', body: '2027年2月のシフトが公開されました', path: '/shifts/2027-02' })
    expect((await db.doc(`devices/${device('d1b')}`).get()).exists).toBe(false)
    expect((await db.doc(`devices/${device('d1a')}`).get()).exists).toBe(true)
  })
  it('変更の公開は、予定が変わった人だけに送る。氏名とメモは入れない', async () => {
    await f('private/notify').set({ hooks: [{ id: 'a', url: SLACK }] })
    await publish(2, [{ version: 2, at: new Date(), note: '技士 s1 の急病', staff: { s2: [{ day: 3, before: '休み', after: '透析' }] } }])
    expect((await run({ type: 'published', version: 2 })).result).toEqual({ sent: 1, failed: 0, chats: [{ name: 'Slack', error: '' }] })
    expect(to()).toEqual(['d2'])
    const text = JSON.stringify(sent) + String(post.mock.calls[0]![1]!.body)
    expect(text).toContain('予定が1日変わりました')
    expect(text).toContain('https://shift.example/shifts/2027-02')
    expect(text).not.toMatch(/技士|急病/)
    expect(post.mock.calls[0]![1]).toMatchObject({ method: 'POST', redirect: 'error' })
  })
  it('公開していない版の合図では送らず、1人の端末は新しい10台までにする', async () => {
    await publish(1)
    await run({ type: 'published', version: 9 })
    expect(push).not.toHaveBeenCalled()
    const batch = db.batch()
    for (let i = 0; i < 30; i++) batch.set(db.doc(`devices/${device(`old${i}`)}`), { uid: device('s1'), updatedAt: new Date(1000 + i) })
    await batch.commit()
    await run({ type: 'published', version: 1 }, 'n2')
    expect(to().filter((x) => x !== 'd2')).toHaveLength(10)
    expect(to()).toContain('d1a')
  })
  it('同じ合図が2回届いても、1回だけ送る', async () => {
    await publish(1)
    await f('notices/n').set({ type: 'published', month: '2027-02', version: 1, createdAt: new Date() })
    push.mockClear()
    await Promise.all([1, 2].map(() => sendNotice({ db, push, fetch: post as typeof fetch, origin: '' }, fid, 'n')))
    expect(push).toHaveBeenCalledTimes(1)
  })
  it('停止した病院と、公開を取り消した月には送らない', async () => {
    expect((await run({ type: 'published', version: 1 }, 'none')).result).toEqual({ sent: 0, failed: 0, chats: [] })
    await publish(1)
    await db.doc(`facilities/${fid}`).update({ suspended: true })
    await run({ type: 'published', version: 1 })
    expect(push).not.toHaveBeenCalled()
  })
  it('投稿先が失敗しても続け、理由にURLを残さない。許していない相手へは接続しない', async () => {
    await f('private/notify').set({ hooks: [{ id: 'a', url: SLACK }, { id: 'b', url: 'https://169.254.169.254/' }, { id: 'c', url: 'https://chat.googleapis.com/v1/spaces/x' }] })
    post.mockImplementationOnce(async () => { throw new Error(`failed ${SLACK}`) }).mockImplementationOnce(async () => new Response('', { status: 404 }))
    const { result } = await run({ type: 'test', month: '' })
    expect(result!.chats).toEqual([{ name: 'Slack', error: '接続できませんでした' }, { name: '不明な投稿先', error: '投稿先のURLが正しくありません' }, { name: 'Google Chat', error: '投稿できませんでした（404）' }])
    expect(post).toHaveBeenCalledTimes(2)
    expect(push).not.toHaveBeenCalled()
  })
  it('締切の前日に1回だけ、まだ出していない人へ知らせる', async () => {
    await f('requests/2027-02_s2').set({ month: '2027-02', staffId: 's2', days: {} })
    const made = async (at: string) => { await remind(db, new Date(at)); return (await f('notices/x').parent.get()).docs }
    expect(await made('2027-01-08T01:00:00Z')).toHaveLength(0)
    expect(await made('2027-01-10T01:00:00Z')).toHaveLength(0)
    const [notice] = await made('2027-01-09T01:00:00Z')
    expect(await made('2027-01-09T01:00:05Z')).toHaveLength(1)
    sent.length = 0
    await sendNotice({ db, push, fetch: post as typeof fetch, origin: '' }, fid, notice!.id)
    expect(to()).toEqual(['d1a', 'd1b'])
    expect(sent[0]!.data!.body).toBe('2027年2月の希望がまだ提出されていません。締切は1月10日(日)です')
  })
  it('募集の開始は、休止中の人を除いて知らせる', async () => {
    await f('staff/s1').update({ active: false })
    await run({ type: 'opened' })
    expect(to()).toEqual(['d2'])
    expect(sent[0]!.data!.path).toBe('/my-requests/2027-02')
  })
})
