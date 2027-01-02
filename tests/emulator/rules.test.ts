import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestContext, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, setLogLevel, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { openFirestoreStore } from '../../src/data/firestore.ts'
import { sample } from '../helpers.ts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

setLogLevel('silent')
let env: RulesTestEnvironment
const DAY = 86_400_000
const CODE = 'abcdefghij0123456789'

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 18180 },
  })
})
afterAll(() => env.cleanup())

/** 病院A・Bに、管理者・作成者・スタッフ2名ずつを用意する */
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await setDoc(doc(db, 'platformAdmins/op'), {})
    for (const f of ['A', 'B']) {
      const at = (path: string) => doc(db, `facilities/${f}/${path}`)
      await setDoc(doc(db, `facilities/${f}`), { name: `病院${f}`, suspended: false })
      for (const [role, n] of [['admin', ''], ['scheduler', ''], ['staff', '1'], ['staff', '2']] as const) {
        const uid = `${role}${n}${f}`
        await setDoc(at(`members/${uid}`), { uid, role, staffId: n ? `s${n}` : null, name: uid, email: `${uid}@x.test` })
      }
      for (const s of ['s1', 's2']) {
        await setDoc(at(`staff/${s}`), { name: s, order: 0, active: true })
        await setDoc(at(`skills/${s}`), { levels: {}, canNight: true, keepSection: false })
        for (const m of ['2027-01', '2027-02']) await setDoc(at(`requests/${m}_${s}`), { month: m, staffId: s, days: {} })
      }
      await setDoc(at('affinities/x'), { a: 's1', b: 's2', strength: 'strong' })
      await setDoc(at('settings/main'), {})
      await setDoc(at('drafts/2027-02'), {})
      await setDoc(at('schedules/2027-01'), {})
      await setDoc(at('versions/2027-01_001'), {})
      await setDoc(at('periods/2027-01'), { deadline: new Date(Date.now() - DAY), offTarget: 10 })
      await setDoc(at('periods/2027-02'), { deadline: new Date(Date.now() + DAY), offTarget: 10 })
      await setDoc(at(`invites/${CODE}`), { facilityName: f, expiresAt: new Date(Date.now() + DAY) })
      await setDoc(at('invites/expired0000000000000'), { facilityName: f, expiresAt: new Date(Date.now() - DAY) })
    }
  })
})

const as = (uid: string, verified = true): ReturnType<RulesTestContext['firestore']> =>
  env.authenticatedContext(uid, { email: `${uid}@x.test`, email_verified: verified }).firestore()
const anonymous = () => env.unauthenticatedContext().firestore()
const read = (uid: string, path: string) => getDoc(doc(as(uid), path))
const list = (uid: string, path: string) => getDocs(collection(as(uid), path))
const COLLECTIONS = ['staff', 'settings', 'periods', 'schedules', 'skills', 'affinities', 'drafts', 'versions', 'requests', 'members', 'joinRequests', 'invites', 'notices', 'private']

/** 互いに影響しない確認を同時に行う */
const each = <T>(items: T[], f: (item: T) => Promise<unknown>) => Promise.all(items.map(f))

describe('匿名のログイン', () => {
  it('同じプロジェクトの別のアプリで匿名のままログインした人は、未ログインと同じに扱う', async () => {
    const guest = env.authenticatedContext('adminA', { email: 'adminA@x.test', email_verified: true, firebase: { sign_in_provider: 'anonymous', identities: {} } }).firestore()
    await assertSucceeds(getDoc(doc(as('adminA'), 'facilities/A')))
    await assertFails(getDoc(doc(guest, 'facilities/A')))
    await assertFails(getDoc(doc(guest, `facilities/A/invites/${CODE}`)))
    await assertFails(setDoc(doc(guest, 'devices/caaaaaaaaaaaaaaaaaaaaa'), { uid: 'adminA', updatedAt: serverTimestamp() }))
  })
})

describe('病院間の分離', () => {
  it.each(['adminA', 'schedulerA', 'staff1A'])('%s は病院Bの情報を読み書きできない', async (uid) => {
    await assertFails(read(uid, 'facilities/B'))
    await each(COLLECTIONS, async (c) => {
      await assertFails(list(uid, `facilities/B/${c}`))
      await assertFails(setDoc(doc(as(uid), `facilities/B/${c}/new`), { name: 'x' }))
    })
  })
  it('未ログインと無所属の人は何も読めない', async () => {
    await each(COLLECTIONS, async (c) => {
      await assertFails(getDocs(collection(anonymous(), `facilities/A/${c}`)))
      await assertFails(list('stranger', `facilities/A/${c}`))
    })
  })
  it('所属一覧は自分の分だけ検索できる', async () => {
    const mine = (uid: string) => getDocs(query(collectionGroup(as('adminA'), 'members'), where('uid', '==', uid)))
    expect((await assertSucceeds(mine('adminA'))).size).toBe(1)
    await assertFails(mine('adminB'))
    await assertFails(getDocs(collectionGroup(as('adminA'), 'members')))
  })
  it('停止した病院のデータは管理者も読めない', async () => {
    await assertSucceeds(updateDoc(doc(as('op'), 'facilities/A'), { suspended: true }))
    await assertFails(list('adminA', 'facilities/A/staff'))
    await assertFails(updateDoc(doc(as('adminA'), 'facilities/A'), { suspended: false }))
    await assertSucceeds(list('adminB', 'facilities/B/staff'))
  })
})

describe('スタッフの権限', () => {
  it('公開された情報だけを読める', async () => {
    await each(['staff', 'settings', 'periods', 'schedules'], (c) => assertSucceeds(list('staff1A', `facilities/A/${c}`)))
    await each(['skills', 'affinities', 'drafts', 'versions', 'requests', 'members', 'joinRequests', 'invites'], async (c) => {
      await assertFails(list('staff1A', `facilities/A/${c}`))
    })
    await each(['skills/s1', 'affinities/x', 'drafts/2027-02', 'members/staff2A'], async (p) => {
      await assertFails(read('staff1A', `facilities/A/${p}`))
    })
  })
  it('AIとの接続の記録は、サーバー以外が作ったり書き換えたりできない', async () => {
    await assertFails(setDoc(doc(as('staff1A'), 'mcpGrants/x'), { uid: 'staff1A', facilityId: 'A' }))
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'mcpGrants/mine'), { uid: 'staff1A', facilityId: 'A' }))
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'mcpCodes/x'), { uid: 'staff1A' }))
    await assertFails(updateDoc(doc(as('staff1A'), 'mcpGrants/mine'), { facilityId: 'B' }))
    await assertFails(read('adminA', 'mcpGrants/mine'))
    await assertFails(list('staff1A', 'mcpGrants'))
    await assertFails(read('staff1A', 'mcpCodes/x'))
    await assertSucceeds(read('staff1A', 'mcpGrants/mine'))
  })
  it('カレンダー登録用のURLは、所属する病院の分だけ作れて、本人だけが見て消せる', async () => {
    const TOKEN = 'a1'.repeat(10)
    const make = (uid: string, over: object = {}, id = TOKEN) => setDoc(doc(as(uid), `calendars/${id}`), { uid, facilityId: 'A', createdAt: serverTimestamp(), ...over })
    await assertFails(make('staff1B'))
    await assertFails(make('stranger'))
    await assertFails(make('staff1A', { uid: 'staff2A' }))
    await assertFails(make('staff1A', { createdAt: new Date(0) }))
    await assertFails(make('staff1A', { staffId: 's2' }))
    await assertFails(make('staff1A', {}, 'short'))
    await assertSucceeds(make('staff1A'))
    await assertFails(make('staff1A')) // 書き換えはできない
    for (const uid of ['staff2A', 'adminA', 'op']) {
      await assertFails(read(uid, `calendars/${TOKEN}`))
      await assertFails(deleteDoc(doc(as(uid), `calendars/${TOKEN}`)))
      await assertFails(list(uid, 'calendars'))
    }
    await assertSucceeds(getDocs(query(collection(as('staff1A'), 'calendars'), where('uid', '==', 'staff1A'))))
    await assertSucceeds(deleteDoc(doc(as('staff1A'), `calendars/${TOKEN}`)))
  })
  it('お知らせを受け取る端末は、自分のものだけを登録し、消せる', async () => {
    const PHONE = 'c'.repeat(22)
    const device = (uid: string, owner = uid, id = PHONE) => setDoc(doc(as(uid), `devices/${id}`), { uid: owner, updatedAt: serverTimestamp() })
    await assertSucceeds(device('staff1A'))
    await assertFails(device('staff2A', 'staff1A', 'd'.repeat(22)))
    for (const id of ['phone', 'a'.repeat(22), 'c'.repeat(23)]) await assertFails(device('staff1A', 'staff1A', id))
    await assertFails(setDoc(doc(as('staff1A'), `devices/${PHONE}`), { uid: 'staff1A', updatedAt: new Date(0) }))
    await assertFails(read('staff1A', `devices/${PHONE}`))
    await assertFails(deleteDoc(doc(as('staff2A'), `devices/${PHONE}`)))
    // 同じ端末に別の人がログインしたら、その人のものになる
    await assertSucceeds(device('staff2A'))
    await assertFails(deleteDoc(doc(as('staff1A'), `devices/${PHONE}`)))
    await assertSucceeds(deleteDoc(doc(as('staff2A'), `devices/${PHONE}`)))
    await assertFails(setDoc(doc(anonymous(), `devices/${'e'.repeat(22)}`), { uid: 'staff1A', updatedAt: serverTimestamp() }))
  })
  it('お知らせを送れるのは作成者以上で、投稿先を扱えるのは管理者だけ', async () => {
    const notice = (uid: string, over: object = {}, id = 'published_2027-01_1') => setDoc(doc(as(uid), `facilities/A/notices/${id}`), { type: 'published', month: '2027-01', version: 1, createdAt: serverTimestamp(), ...over })
    await assertFails(notice('staff1A'))
    await assertFails(notice('schedulerB'))
    await assertFails(notice('schedulerA', {}, 'other'))
    await assertFails(notice('schedulerA', { version: 2 }))
    await assertSucceeds(notice('schedulerA'))
    await assertFails(notice('schedulerA')) // 同じお知らせは2回送れない
    await assertSucceeds(notice('schedulerA', { type: 'opened', version: null }, 'opened_2027-01'))
    await assertFails(notice('schedulerA', { type: 'test', month: '' }, 'x'))
    await assertSucceeds(notice('adminA', { type: 'test', month: '', version: null }, 'x'))
    await each([{ type: 'remind' }, { month: '../x' }, { month: 1 }, { result: {} }, { startedAt: null }, { createdAt: new Date(0) }], (over) => assertFails(notice('adminA', { version: 3, ...over }, 'published_2027-01_3')))
    await each(['staff1A', 'schedulerA', 'adminB', 'op'], async (uid) => {
      await assertFails(read(uid, 'facilities/A/private/notify'))
      await assertFails(setDoc(doc(as(uid), 'facilities/A/private/notify'), { hooks: [] }))
    })
    await assertSucceeds(setDoc(doc(as('adminA'), 'facilities/A/private/notify'), { hooks: [] }))
  })
  it('AIとの接続を許可できるのは管理者だけ', async () => {
    await assertFails(updateDoc(doc(as('staff1A'), 'facilities/A'), { mcp: true }))
    await assertFails(updateDoc(doc(as('schedulerA'), 'facilities/A'), { mcp: true }))
    await assertFails(updateDoc(doc(as('adminA'), 'facilities/A'), { mcp: 'yes' }))
    await assertSucceeds(updateDoc(doc(as('adminA'), 'facilities/A'), { mcp: true }))
  })
  it('設定やシフトを変更できない', async () => {
    await each(['staff', 'settings', 'periods', 'schedules', 'skills', 'affinities', 'drafts'], async (c) => {
      await assertFails(setDoc(doc(as('staff1A'), `facilities/A/${c}/x`), {}))
    })
  })
  it('自分の権限を上げられない', async () => {
    await assertFails(updateDoc(doc(as('staff1A'), 'facilities/A/members/staff1A'), { role: 'admin' }))
    await assertFails(updateDoc(doc(as('staff1A'), 'facilities/A/members/staff1A'), { staffId: 's2' }))
  })
  it('締切前の自分の希望だけを読み書きできる', async () => {
    const save = (uid: string, month: string, staffId: string, id = `${month}_${staffId}`) =>
      setDoc(doc(as(uid), `facilities/A/requests/${id}`), { month, staffId, days: { 3: 'off' } })
    await assertSucceeds(save('staff1A', '2027-02', 's1'))
    await assertSucceeds(read('staff1A', 'facilities/A/requests/2027-02_s1'))
    await assertSucceeds(read('staff1A', 'facilities/A/requests/2027-01_s1'))
    await assertSucceeds(setDoc(doc(as('staff1A'), 'facilities/A/requests/2027-02_s1'), { month: '2027-02', staffId: 's1', days: { 3: 'noNight' } }))
    await each([{ 32: 'off' }, { 3: '通院のため' }], (days) =>
      assertFails(setDoc(doc(as('staff1A'), 'facilities/A/requests/2027-02_s1'), { month: '2027-02', staffId: 's1', days })))
    await assertFails(save('staff1A', '2027-01', 's1')) // 締切後
    await assertFails(save('staff1A', '2027-03', 's1')) // 募集前
    await assertFails(save('staff1A', '2027-02', 's2'))
    await assertFails(save('staff1A', '2027-02', 's2', '2027-02_s1')) // IDと中身の不一致
    await assertFails(read('staff1A', 'facilities/A/requests/2027-02_s2'))
    await assertFails(save('schedulerB', '2027-02', 's1'))
    await assertSucceeds(save('schedulerA', '2027-01', 's1')) // 作成者は締切後も代理入力できる
  })
})

describe('シフト作成者と管理者の権限', () => {
  it('作成者はシフト関連を編集できるが、メンバーは管理できない', async () => {
    await each(['staff', 'settings', 'periods', 'schedules', 'skills', 'affinities', 'drafts'], async (c) => {
      await assertSucceeds(list('schedulerA', `facilities/A/${c}`))
      await assertSucceeds(setDoc(doc(as('schedulerA'), `facilities/A/${c}/x`), {}))
    })
    await each(['members', 'joinRequests', 'invites'], (c) => assertFails(list('schedulerA', `facilities/A/${c}`)))
    await assertFails(updateDoc(doc(as('schedulerA'), 'facilities/A/members/staff1A'), { role: 'admin' }))
  })
  it('公開した版は、作成者にも書き換えや削除ができない', async () => {
    const version = (uid: string, id: string) => doc(as(uid), `facilities/A/versions/${id}`)
    await assertSucceeds(list('schedulerA', 'facilities/A/versions'))
    const doc2 = { month: '2027-01', version: 2, rows: {}, staff: [], sections: [], publishedAt: new Date(), publishedBy: 'schedulerA', note: '' }
    // 番号のずれた控えや、ほかの人の名前の控えは作れない
    await each([{ month: '2027-02' }, { version: 3 }, { publishedBy: 'adminA' }, { rows: null }, { extra: 1 }], (over) =>
      assertFails(setDoc(version('schedulerA', '2027-01_002'), { ...doc2, ...over })))
    await assertFails(setDoc(version('schedulerA', 'x'), doc2))
    await assertSucceeds(setDoc(version('schedulerA', '2027-01_002'), doc2))
    await assertFails(setDoc(version('schedulerA', '2027-01_002'), { ...doc2, note: '書き換え' }))
    await assertFails(deleteDoc(version('schedulerA', '2027-01_001')))
    await assertFails(setDoc(version('staff1A', '2027-01_003'), {}))
    // データの読み込みで置き換えるため、管理者にだけ認める
    await assertSucceeds(setDoc(version('adminA', '2027-01_002'), { month: '2027-02' }))
    await assertSucceeds(deleteDoc(version('adminA', '2027-01_001')))
  })
  it('管理者は他人の権限を変えられるが、自分の権限の変更や削除はできない', async () => {
    const m = (uid: string) => doc(as('adminA'), `facilities/A/members/${uid}`)
    await assertSucceeds(updateDoc(m('staff1A'), { role: 'scheduler' }))
    await assertFails(updateDoc(m('staff1A'), { role: 'owner' }))
    await assertFails(updateDoc(m('staff1A'), { staffId: 'missing' }))
    await assertSucceeds(updateDoc(m('adminA'), { staffId: 's1' }))
    await assertFails(updateDoc(m('adminA'), { role: 'staff' }))
    await assertFails(deleteDoc(m('adminA')))
    await assertSucceeds(deleteDoc(m('staff2A')))
  })
})

describe('招待と参加', () => {
  const join = (uid: string, code: string, over = {}) => setDoc(doc(as(uid), `facilities/A/joinRequests/${uid}`), {
    uid, name: '新人', email: `${uid}@x.test`, inviteCode: code, ...over })

  it('有効な招待コードがあるときだけ申請できる', async () => {
    await assertSucceeds(join('new', CODE))
    await assertFails(join('new2', 'expired0000000000000'))
    await assertFails(join('new2', 'wrong000000000000000'))
    await assertFails(join('new2', CODE, { email: 'fake@x.test' }))
    await assertFails(join('staff1A', CODE))
  })
  it('確認していないメールアドレスでは申請できない。アドレスがなければ、空で申請する', async () => {
    const send = (db: ReturnType<typeof as>, uid: string, email: string) => setDoc(doc(db, `facilities/A/joinRequests/${uid}`), { uid, name: '技士 花子', email, inviteCode: CODE })
    await assertFails(send(as('new', false), 'new', 'new@x.test'))
    await assertFails(send(as('new', false), 'new', ''))
    const oidc = env.authenticatedContext('oidc').firestore()
    await assertFails(send(oidc, 'oidc', 'staff1A@x.test'))
    await assertSucceeds(send(oidc, 'oidc', ''))
  })
  it('申請しただけでは読めず、管理者の承認で参加できる', async () => {
    await assertSucceeds(join('new', CODE))
    await assertFails(list('new', 'facilities/A/staff'))
    const member = { uid: 'new', role: 'staff', staffId: null, name: '新人', email: 'new@x.test' }
    await assertFails(setDoc(doc(as('new'), 'facilities/A/members/new'), member))
    await assertFails(setDoc(doc(as('schedulerA'), 'facilities/A/members/new'), member))
    const db = as('adminA'), batch = writeBatch(db)
    batch.set(doc(db, 'facilities/A/members/new'), member)
    batch.delete(doc(db, 'facilities/A/joinRequests/new'))
    await assertSucceeds(batch.commit())
    await assertSucceeds(list('new', 'facilities/A/staff'))
  })
  it('申請していない人を管理者が勝手に追加できない', async () => {
    await assertFails(setDoc(doc(as('adminA'), 'facilities/A/members/x'), { uid: 'x', role: 'staff', staffId: null, name: 'x', email: '' }))
  })
})

describe('運営者と最初の管理者', () => {
  const codeHash = createHash('sha256').update(CODE).digest('hex')
  const create = (uid: string) => {
    const db = as(uid), batch = writeBatch(db)
    batch.set(doc(db, 'facilities/C'), { name: '病院C', suspended: false })
    batch.set(doc(db, 'ownerInvites/C'), { email: 'owner@x.test', facilityName: '病院C', codeHash })
    return batch.commit()
  }
  const claim = (uid: string, { verified = true, code = CODE, claimedBy = uid } = {}) => {
    const db = as(uid, verified), batch = writeBatch(db)
    batch.set(doc(db, `facilities/C/members/${uid}`), { uid, role: 'admin', staffId: null, name: uid, email: '' })
    batch.update(doc(db, 'ownerInvites/C'), { code, claimedBy })
    return batch.commit()
  }

  it('運営者だけが病院を追加でき、病院の中身は読めない', async () => {
    await assertFails(create('adminA'))
    await assertSucceeds(create('op'))
    await each(COLLECTIONS, (c) => assertFails(list('op', `facilities/A/${c}`)))
    await assertFails(setDoc(doc(as('op'), 'facilities/A/members/op'), { uid: 'op', role: 'admin', staffId: null, name: '', email: '' }))
    // 既存の病院に招待を作って入り込むこともできない
    await assertFails(setDoc(doc(as('op'), 'ownerInvites/A'), { email: 'op@x.test', facilityName: 'A', codeHash }))
    await assertFails(setDoc(doc(as('adminA'), 'platformAdmins/adminA'), {}))
  })
  it('指定された確認済みメールの本人が、コードを示したときだけ、一度だけ管理者になれる', async () => {
    await assertSucceeds(create('op'))
    await assertFails(claim('stranger'))
    await assertFails(claim('owner', { verified: false }))
    await assertFails(claim('owner', { code: 'zzzzzzzzzz0123456789' }))
    await assertFails(claim('owner', { code: codeHash })) // 読める値では登録できない
    await assertFails(claim('owner', { claimedBy: 'stranger' }))
    const db = as('owner')
    await assertFails(updateDoc(doc(db, 'ownerInvites/C'), { code: CODE, claimedBy: 'owner' })) // 登録と同時でなければならない
    await assertFails(updateDoc(doc(db, 'ownerInvites/C'), { codeHash: 'a'.repeat(64) }))
    await assertFails(setDoc(doc(db, 'facilities/C/members/owner'), { uid: 'owner', role: 'admin', staffId: null, name: '', email: '' }))
    await assertFails(deleteDoc(doc(as('owner'), 'ownerInvites/C')))
    await assertSucceeds(getDocs(query(collection(as('owner'), 'ownerInvites'), where('email', '==', 'owner@x.test'))))
    await assertSucceeds(claim('owner'))
    await assertSucceeds(list('owner', 'facilities/C/members'))
    await assertFails(claim('owner'))
    await assertFails(deleteDoc(doc(as('stranger'), 'ownerInvites/C')))
    await assertSucceeds(deleteDoc(doc(as('owner'), 'ownerInvites/C')))
    await assertFails(claim('owner'))
  })
  it('運営者は、宛先とコードを作り直せる。前のコードは使えない', async () => {
    await assertSucceeds(create('op'))
    const invite = (db: ReturnType<typeof as>) => doc(db, 'ownerInvites/C')
    await assertFails(updateDoc(invite(as('op')), { codeHash: 'short' }))
    await assertFails(updateDoc(invite(as('op')), { claimedBy: 'op' }))
    await assertSucceeds(updateDoc(invite(as('op')), { codeHash: createHash('sha256').update('new').digest('hex') }))
    await assertFails(claim('owner'))
    await assertSucceeds(claim('owner', { code: 'new' }))
  })
})

describe('利用者による病院の登録', () => {
  const C = 'C'.repeat(20), D = 'D'.repeat(20)
  type Part = 'facility' | 'member' | 'signup'
  const open = (v: boolean) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'platform/signup'), { open: v }) })
  const found = (uid: string, { fid = C, verified = true, skip = '' as Part | '', facility = {}, member = {}, signup = {}, db = as(uid, verified) } = {}) => {
    const batch = writeBatch(db)
    if (skip !== 'facility') batch.set(doc(db, `facilities/${fid}`), { name: '新しい病院', suspended: false, ...facility })
    if (skip !== 'member') batch.set(doc(db, `facilities/${fid}/members/${uid}`), { uid, role: 'admin', staffId: null, name: '', email: `${uid}@x.test`, ...member })
    if (skip !== 'signup') batch.set(doc(db, `signups/${uid}`), { facilityId: fid, createdAt: serverTimestamp(), ...signup })
    return batch.commit()
  }

  it('受け付けている間だけ、確認済みのアカウントが、1人につき1つ登録して管理者になれる', async () => {
    await assertFails(found('new')) // 初めは止めてある
    await open(false)
    await assertFails(found('new'))
    await open(true)
    await assertFails(found('new', { verified: false }))
    await assertSucceeds(found('new'))
    await assertSucceeds(setDoc(doc(as('new'), `facilities/${C}/staff/s`), { name: 's', order: 0, active: true }))
    await assertFails(found('new', { fid: D })) // 2つ目
    await assertFails(deleteDoc(doc(as('new'), 'signups/new')))
    await assertFails(updateDoc(doc(as('new'), 'signups/new'), { facilityId: D }))
    await assertFails(list('adminA', `facilities/${C}/staff`))
    await open(false)
    await assertFails(found('other', { fid: D }))
    await assertSucceeds(list('new', `facilities/${C}/staff`)) // 止めても、登録済みの病院は使える
  })
  it('既存の病院には入れず、3つの書き込みは欠かせない', async () => {
    await open(true)
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), `facilities/${D}`), { name: '既存', suspended: false }) })
    await assertFails(found('new', { fid: D }))
    await assertFails(found('new', { fid: D, skip: 'facility' }))
    for (const skip of ['facility', 'member', 'signup'] as const) await assertFails(found('new', { skip }))
    await assertFails(found('new', { fid: 'short' }))
    await assertFails(found('new', { signup: { facilityId: D } }))
    await assertFails(found('new', { signup: { extra: 1 } }))
  })
  it('停止や機能の設定、別人の名義では登録できない', async () => {
    await open(true)
    for (const facility of [{ suspended: true }, { mcp: true }, { name: '' }, { name: 'x'.repeat(101) }, { extra: 1 }]) await assertFails(found('new', { facility }))
    for (const member of [{ role: 'staff' }, { uid: 'x' }, { email: 'x@x.test' }, { staffId: 's1' }]) await assertFails(found('new', { member }))
    const guest = env.authenticatedContext('new', { email: 'new@x.test', email_verified: true, firebase: { sign_in_provider: 'anonymous', identities: {} } }).firestore()
    await assertFails(found('new', { db: guest }))
    await assertSucceeds(found('new'))
  })
  it('受け付けの切り替えは、利用者にはできない。見るのは誰でもできる', async () => {
    await open(false)
    await each(['new', 'adminA', 'op'], (uid) => assertFails(setDoc(doc(as(uid), 'platform/signup'), { open: true })))
    await assertSucceeds(getDoc(doc(anonymous(), 'platform/signup')))
    await assertFails(getDoc(doc(anonymous(), 'platform/other')))
    await assertFails(read('adminB', 'signups/adminA'))
  })
})

describe('全データの読み込み', () => {
  const store = (uid: string) => openFirestoreStore(as(uid) as unknown as Firestore, 'A')
  it('管理者は、権限ルールを通して多くのデータを置き換えられる。別の病院には影響しない', async () => {
    const data = await sample(900)
    await store('adminA').replaceAll(data)
    expect(await store('adminA').readAll()).toEqual(data)
    expect((await list('adminB', 'facilities/B/staff')).size).toBe(2)
  })
  it('スタッフと別の病院の人は、書き出しも置き換えもできない', () => each(['staff1A', 'adminB'], async (uid) => {
    await assertFails(store(uid).readAll())
    await assertFails(store(uid).replaceAll(await sample()))
  }))
})
