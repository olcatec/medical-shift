import { randomUUID } from 'node:crypto'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { calendarFeed } from '../../src/calendar/feed.ts'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18180'
const admin = initializeApp({ projectId: 'demo-calendar' }, 'calendar-test')
const db = getFirestore(admin)
afterAll(() => deleteApp(admin))

let fid = '', token = ''
const f = (path: string) => db.doc(`facilities/${fid}/${path}`)
const get = (t = token, month = '2027-02') => calendarFeed(db, `/calendar/${t}.ics`, month)
const events = (body: string) => [...body.matchAll(/DTSTART;VALUE=DATE:(\d+)[^]*?SUMMARY:(.+)\r\n/g)].map((m) => `${m[1]} ${m[2]}`)
const off = { sectionId: null, night: false, after: false, onCall: null }
const publish = (month: string, sectionId: string, version = 1) => f(`schedules/${month}`).set({
  rows: { s1: [{ ...off, sectionId }, off], s2: [off, { ...off, sectionId, night: true }] }, staff: [{ id: 's1', name: '技士 花子' }, { id: 's2', name: '技士 太郎' }],
  sections: [{ id: 'a', name: '透析' }, { id: 'b', name: '手術室' }], updatedAt: new Date('2027-01-20T00:00:00Z'), version, changes: [{ version, note: '急な欠員', at: new Date(), staff: {} }] })

beforeEach(async () => {
  fid = `calendar-${randomUUID()}`
  token = randomUUID().replaceAll('-', '').slice(0, 20)
  await db.doc(`facilities/${fid}`).set({ name: '病院', suspended: false })
  await f('members/u1').set({ uid: 'u1', role: 'staff', staffId: 's1', name: '技士 花子', email: 'hanako@example.com' })
  await db.doc(`calendars/${token}`).set({ uid: 'u1', facilityId: fid, createdAt: new Date() })
  await publish('2027-02', 'a')
})

describe('カレンダーの登録用URL', () => {
  it('公開されたシフトから、本人の予定だけを返す', async () => {
    await f('drafts/2027-03').set({ rows: { s1: [{ ...off, sectionId: 'a' }] }, locks: {}, updatedAt: new Date() })
    const { status, body } = await get()
    expect([status, events(body)]).toEqual([200, ['20270201 透析']])
    for (const secret of ['花子', '太郎', '急な欠員', 'example.com', 'DTSTART;VALUE=DATE:20270202']) expect(body).not.toContain(secret)
  })
  it('変更して公開すると、同じ予定として中身が変わる。取り消すと消える', async () => {
    const uid = (b: string) => /UID:(.+)\r/.exec(b)?.[1]
    const before = (await get()).body
    await publish('2027-02', 'b', 2)
    const after = (await get()).body
    expect([events(after), uid(after)]).toEqual([['20270201 手術室'], uid(before)])
    expect(after).toContain('SEQUENCE:2')
    await f('schedules/2027-02').delete()
    expect(events((await get()).body)).toEqual([])
  })
  it('先々月から3か月先までを返す', async () => {
    for (const m of ['2026-11', '2026-12', '2027-05', '2027-06']) await publish(m, 'a')
    expect(events((await get()).body).map((e) => e.slice(0, 6))).toEqual(['202612', '202702', '202705'])
  })
  it('病院から外れた人、表に入らない人、停止中の病院には、空のカレンダーを返す', async () => {
    const empty = async () => { const r = await get(); expect(r.status).toBe(200); expect(r.body).toContain('BEGIN:VCALENDAR'); expect(events(r.body)).toEqual([]) }
    await db.doc(`facilities/${fid}`).update({ suspended: true })
    await empty()
    await db.doc(`facilities/${fid}`).update({ suspended: false })
    await f('members/u1').update({ staffId: null })
    await empty()
    await f('members/u1').delete()
    await empty()
  })
  it('知らないURLと、消したURLは見つからない', async () => {
    await db.doc(`calendars/${token}`).delete()
    expect((await get()).status).toBe(404)
    for (const t of ['', 'short', `${token}x`, `${token.slice(0, 18)}/x`, '%2e%2e%2f']) expect((await get(t)).status).toBe(404)
  })
})
