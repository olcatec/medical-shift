// Firebase版: 最初の管理者の登録から、招待・承認・権限変更・除名・停止まで。エミュレータの中で動かす
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'
import { addMonths, monthLabel, thisMonth } from '../../src/domain/calendar.ts'
import { createHash } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { calendarFeed } from '../../src/calendar/feed.ts'
import { createCloudHandler } from '../../src/mcp/cloud.ts'
import { openAs } from '../../src/mcp/openAs.ts'
import { sendNotice } from '../../src/notify/send.ts'
import { ownerLink, registerFacility } from '../../scripts/lib/bootstrap.ts'
import { defaultSettings, newSection } from '../../src/domain/setup.ts'
import { openSettings, openStaff } from './menu.ts'

const PROJECT = 'demo-medical-shift'
const DOCS = `http://127.0.0.1:18180/v1/projects/${PROJECT}/databases/(default)/documents`
const URL_ = 'http://127.0.0.1:4180'
const shots = process.env.SHOTS

/** 権限ルールを通さずに書き込む（運営者の操作の代わり） */
async function seed(path: string, fields: object) {
  const res = await fetch(`${DOCS}/${path}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
  })
  assert.ok(res.ok, await res.text())
}
/** ふつうのオブジェクトを、FirestoreのREST形式へ直す */
const toValue = (v: unknown): object =>
  v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
  : { mapValue: { fields: toFields(v as object) } }
const toFields = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]))
async function verifyEmail(email: string) {
  const res = await fetch(`http://127.0.0.1:19199/emulator/v1/projects/${PROJECT}/oobCodes`)
  const { oobCodes } = await res.json() as { oobCodes: { email: string; oobLink: string }[] }
  const link = oobCodes.findLast((c) => c.email === email)?.oobLink
  assert.ok(link, `確認メールが送信されていない: ${email}`)
  await fetch(link)
}
async function signUp(page: Page, email: string) {
  await page.getByRole('button', { name: '新規登録' }).click()
  await page.getByLabel('メールアドレス').fill(email)
  await page.getByLabel('パスワード').fill('Passw0rd!x')
  await page.getByRole('button', { name: '新規登録' }).click()
}

const server = await preview({ build: { outDir: 'dist-e2e' }, preview: { port: 4180, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
const failures: string[] = []
const open = async (name: string) => {
  const page = await (await browser.newContext({ locale: 'ja-JP' })).newPage()
  page.setDefaultTimeout(15_000)
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) console.error(`${name}: ${m.text()}`) })
  // 画面のないEdgeは、アプリの追加の案内を画面で受け取ると終了できなくなる
  await page.addInitScript(() => addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true))
  page.on('pageerror', (e) => failures.push(`${name}: ${e.message}`))
  return page
}
const admin = await open('admin'), staff = await open('staff'), oidc = await open('oidc')
const month = addMonths(thisMonth(), 1)

/** OIDCの設定がある環境でだけボタンが出て、ログインできる */
async function oidcLogin() {
  await oidc.route('**/config.json', (r) => r.fulfill({ json: { oidc: { providerId: 'oidc.example', label: 'テストID' } } }))
  await oidc.goto(URL_)
  const [popup] = await Promise.all([oidc.waitForEvent('popup'), oidc.getByRole('button', { name: 'テストIDで続ける' }).click()])
  // エミュレータの疑似ログイン画面は、表示後しばらくボタンが反応しないことがある
  const generate = popup.getByRole('button', { name: /Auto-generate/ })
  for (let i = 0; i < 10 && !(await generate.isVisible()); i++) {
    await popup.getByRole('button', { name: /Add new account/ }).click()
    await generate.waitFor({ timeout: 1000 }).catch(() => {})
  }
  await generate.click()
  await popup.getByRole('button', { name: /Sign in with/ }).click()
  await oidc.getByText('まだ病院に参加していません').waitFor()
}
/** AIとの接続口。本番では Cloud Functions で動くものを、このプロセスで動かす */
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18180'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19199'
const AI = 'https://claude.ai/client.json', CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const firebase = initializeApp({ projectId: PROJECT }), auth = getAuth(firebase)
const handle = createCloudHandler({
  origin: URL_, version: 'e2e', db: getFirestore(firebase), clientHosts: ['claude.ai'], verifyIdToken: (t) => auth.verifyIdToken(t),
  fetch: (async () => Response.json({ client_id: AI, redirect_uris: [CALLBACK] })) as typeof fetch,
  openAs: async (uid) => openAs({ projectId: PROJECT, apiKey: 'demo' }, await auth.createCustomToken(uid), { auth: '127.0.0.1:19199', firestore: '127.0.0.1:18180' }),
  solve: async () => { throw new Error('not used') },
})
for (const page of [admin, staff]) {
  await page.route('**/config.json', (r) => r.fulfill({ json: { mcp: true, calendar: true, notify: { vapidKey: `B${'A'.repeat(86)}`, appId: '1:1:web:demo' } } }))
  await page.route('**/oauth/**', async (r) => {
    const q = r.request(), res = await handle(new Request(q.url(), { method: q.method(), headers: await q.allHeaders(), body: q.postData() }))
    await r.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() })
  })
  await page.route(`${CALLBACK}**`, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: 'AIの画面' }))
}

/** 端末の登録。本物の配信サーバーの代わりに、決まった返事をする。通知の表示は実物の sw.js で確かめる */
let phone = ''
await staff.context().grantPermissions(['notifications'], { origin: URL_ })
await staff.addInitScript(() => {
  const subscription = { endpoint: 'https://push.example/1', options: {}, getKey: () => new Uint8Array(16).buffer, unsubscribe: async () => true, toJSON: () => ({}) }
  PushManager.prototype.getSubscription = async () => null
  PushManager.prototype.subscribe = async () => subscription as unknown as PushSubscription
})
await staff.route('https://firebaseinstallations.googleapis.com/**', (r) => {
  phone = r.request().postDataJSON()?.fid ?? phone
  return r.fulfill({ json: { fid: phone, refreshToken: 'r', authToken: { token: 't', expiresIn: '604800s' }, token: 't', expiresIn: '604800s' } })
})
await staff.route('https://fcmregistrations.googleapis.com/**', (r) => r.fulfill({ json: { name: `projects/${PROJECT}/registrations/${phone}` } }))
const pushed: { fid: string; body: string; path: string }[] = []
/** 画面が作った合図を、Cloud Functions の代わりに処理する */
async function deliver(fid: string, type: string) {
  for (let i = 0; i < 50; i++) {
    const found = (await getFirestore(firebase).collection(`facilities/${fid}/notices`).where('type', '==', type).get()).docs.find((d) => !d.get('startedAt'))
    if (found) return sendNotice({ db: getFirestore(firebase), origin: URL_, fetch: (async () => new Response('ok')) as typeof fetch,
      push: async (m) => { pushed.push(...m.map((x) => ({ fid: x.fid, body: x.data!.body!, path: x.data!.path! }))); return m.map(() => ({ ok: true, gone: false })) } }, fid, found.id)
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(`お知らせの合図がない: ${type}`)
}

try {
  // 導入コマンドと同じ処理で登録する
  const owner = await registerFacility({ projectId: PROJECT, token: 'owner', host: 'http://127.0.0.1:18180' }, 'テスト病院', 'owner@example.com'), FID = owner.id

  const oidcDone = oidcLogin()
  oidcDone.catch(() => {}) // 失敗は最後の await で報告する

  // 初期設定の画面は electron.ts で確かめる
  const dialysis = newSection('dialysis', '透析', { weekday: 1 })
  dialysis.onCall = { need: { weekday: 1, saturday: 0, sunday: 0, holiday: 0 }, skipLevel: 2 }
  await seed(`facilities/${FID}/settings/main`, toFields({
    ...defaultSettings(), setupStep: null, sections: [dialysis], night: { need: 1, includesDay: true, minGap: 2, skills: [] } }))

  // 最初の管理者: メール確認が済むまでは管理者になれない
  await admin.goto(URL_)
  assert.equal(await admin.getByRole('button', { name: 'テストIDで続ける' }).count(), 0)

  // ログインせずにデモを試し、終えるとログイン画面へ戻る
  await admin.getByRole('link', { name: 'ログインせずにデモを試す' }).click()
  await admin.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await admin.getByRole('link', { name: 'シフト作成' }).click()
  await admin.getByRole('button', { name: '空の表から手で作る' }).click()
  await admin.getByRole('button', { name: /^スタッフ30 1日:/ }).waitFor()
  await admin.getByRole('button', { name: 'デモを終える' }).click()
  await admin.getByRole('button', { name: 'Googleで続ける' }).waitFor()
  await signUp(admin, 'owner@example.com')
  await admin.getByText('まだ病院に参加していません').waitFor()
  // リンクがなければ、メールの確認が済んでも管理者になれない
  await admin.goto(ownerLink(URL_, { ...owner, code: 'wrong' }))
  await admin.getByRole('button', { name: '確認しました' }).click()
  await admin.getByRole('alert').waitFor()
  await verifyEmail('owner@example.com')
  await admin.getByRole('button', { name: '確認しました' }).click()
  await admin.getByRole('button', { name: '管理者として始める' }).click()
  await admin.getByText('リンクが正しくない').waitFor()
  await admin.goto(ownerLink(URL_, owner))
  await admin.getByText('「テスト病院」の管理者になります').waitFor()
  if (shots) await admin.screenshot({ path: `${shots}/start.png` })
  await admin.getByRole('button', { name: '管理者として始める' }).click()
  await admin.getByRole('button', { name: '開く' }).click()

  // スタッフの登録と招待
  await admin.getByRole('link', { name: 'スタッフ', exact: true }).first().click()
  for (const name of ['技士 花子', '技士 太郎']) {
    await admin.getByLabel('追加するスタッフの氏名').fill(name)
    await admin.getByRole('button', { name: '追加' }).click()
    await admin.getByLabel(`${name}の氏名`).waitFor()
  }
  await openSettings(admin, 'メンバーと招待')
  await admin.getByRole('button', { name: '招待リンクを作成' }).click()
  const link = await admin.getByRole('textbox', { name: '招待リンク' }).inputValue()

  // スタッフ: 招待リンクから申請
  await staff.goto(link)
  await signUp(staff, 'hanako@example.com')
  await staff.getByText('参加を申請する前に').waitFor()
  assert.equal(await staff.getByLabel('氏名').count(), 0)
  await verifyEmail('hanako@example.com')
  await staff.getByRole('button', { name: '確認しました' }).click()
  await staff.getByLabel('氏名').fill('技士 花子')
  await staff.getByRole('button', { name: '参加を申請' }).click()
  await staff.getByText('申請しました').waitFor()

  // 承認: 同じ氏名のスタッフが自動で選ばれる
  const request = admin.getByRole('region', { name: '参加申請' })
  await request.waitFor()
  await admin.getByRole('link', { name: /^設定\s*承認待ち\s*1\s*件$/ }).waitFor()
  assert.equal(await request.getByLabel('対応するスタッフ').locator('option:checked').innerText(), '技士 花子')
  if (shots) await admin.screenshot({ path: `${shots}/members.png`, fullPage: true })
  await request.getByRole('button', { name: '承認' }).click()
  await staff.getByText('参加しました').waitFor()
  await staff.getByRole('button', { name: '開く' }).click()
  await staff.getByRole('heading', { name: 'テスト病院' }).waitFor()
  assert.deepEqual(await staff.getByRole('navigation').getByRole('link').allInnerTexts(), ['ホーム', 'シフト表', '自分の希望'])

  // 通知を受け取る
  await staff.getByRole('button', { name: '通知を受け取る' }).click()
  await staff.getByRole('button', { name: '通知を止める' }).waitFor()
  const devices = getFirestore(firebase).collection('devices')
  assert.ok((await devices.doc(phone).get()).get('uid'))

  // 募集を始めると、スタッフの画面に出る
  await admin.getByRole('link', { name: '休暇希望' }).click()
  await admin.getByRole('button', { name: '募集を始める' }).click()
  assert.match(await admin.getByLabel('案内文', { exact: true }).innerText(), new RegExp(`/my-requests/${month}`))
  await admin.getByRole('dialog').getByRole('button', { name: '閉じる' }).click()
  await deliver(FID, 'opened')
  assert.deepEqual(pushed.map((p) => [p.fid, p.path]), [[phone, `/my-requests/${month}`]])
  // 受け取ったものを、通知として表示する
  const cdp = await staff.context().newCDPSession(staff)
  const worker = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { if (e.registrations[0]) resolve(e.registrations[0].registrationId) }))
  await cdp.send('ServiceWorker.enable')
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: URL_, registrationId: await worker, data: JSON.stringify({ data: { title: 'シフト作成', ...pushed[0] } }) })
  const shown = await staff.evaluate(async () => {
    const r = await navigator.serviceWorker.ready
    for (let i = 0; i < 50; i++) { const [n] = await r.getNotifications(); if (n) return [n.title, n.body, n.data.path]; await new Promise((f) => setTimeout(f, 100)) }
    return null
  })
  assert.deepEqual(shown, ['シフト作成', pushed[0]!.body, `/my-requests/${month}`])
  await staff.getByText('未提出', { exact: true }).waitFor()
  await staff.getByRole('main').getByRole('link', { name: /まで/ }).click()

  // 提出するまでは管理者に見えない
  await staff.getByRole('button', { name: '5日: なし', exact: true }).click()
  await staff.getByRole('button', { name: '4日: なし', exact: true }).click()
  await staff.getByRole('button', { name: '4日: 休み必須', exact: true }).click()
  await staff.getByRole('button', { name: '4日: なし', exact: true }).waitFor()
  await staff.getByRole('radio', { name: 'できれば休み' }).click()
  await staff.getByRole('button', { name: '6日: なし', exact: true }).click()
  // 当直・オンコールの免除。まとめて入れても、休みの希望は変わらない
  await staff.getByRole('button', { name: '空いている日をすべて「免」にする' }).click()
  await staff.getByRole('button', { name: '7日: 当直・オンコール免除', exact: true }).waitFor()
  await staff.getByRole('button', { name: '「免」をすべて外す' }).click()
  await staff.getByRole('radio', { name: '当直・オンコール免除' }).click()
  await staff.getByRole('button', { name: '12日: なし', exact: true }).click()
  await staff.getByText('未提出の変更があります').waitFor()
  await admin.getByText('未入力 2名').waitFor()
  // 通信できない間は、提出済みと表示しない
  await staff.context().setOffline(true)
  await staff.getByRole('button', { name: '提出' }).click()
  await staff.getByText('送信中です').waitFor()
  await staff.getByText('変更をまだ送信できていません').waitFor()
  assert.equal(await staff.getByText('提出済みです').count(), 0)
  await staff.context().setOffline(false)
  await staff.getByText('提出済みです').waitFor({ timeout: 40_000 })
  await staff.getByText('変更をまだ送信できていません').waitFor({ state: 'detached' })
  await admin.getByRole('button', { name: '技士 花子 5日: 休み必須' }).waitFor()
  await admin.getByRole('button', { name: '技士 花子 6日: できれば休み' }).waitFor()
  await admin.getByRole('button', { name: '技士 花子 12日: 当直・オンコール免除' }).waitFor()
  await admin.getByText('未入力 1名: 技士 太郎').waitFor()
  await admin.getByLabel('5日の休み希望 1名').waitFor()
  await admin.getByLabel('12日の休み希望 0名').waitFor()
  await admin.getByRole('link', { name: 'ホーム' }).click()
  await admin.getByText(/まで・未提出 1名（技士 太郎）/).waitFor()
  await admin.getByText('未作成').waitFor()
  if (shots) await admin.screenshot({ path: `${shots}/home-planner.png`, fullPage: true })
  await admin.getByRole('link', { name: '休暇希望', exact: true }).click()
  await staff.getByRole('link', { name: 'ホーム' }).click()
  await staff.getByText('提出済み（3日）').waitFor()
  await staff.goto(`${URL_}/my-requests/${month}`)
  if (shots) {
    await staff.getByText('提出済みです').waitFor()
    await staff.setViewportSize({ width: 390, height: 800 })
    await staff.screenshot({ path: `${shots}/my-requests.png`, fullPage: true })
    await admin.screenshot({ path: `${shots}/requests.png`, fullPage: true })
    await staff.setViewportSize({ width: 1280, height: 720 })
  }

  // 締め切ると変更できない。管理者は代理で変更できる
  await admin.getByLabel('希望の締切').fill('2020-01-01')
  await admin.getByRole('button', { name: '変更を保存' }).click()
  await staff.getByText('締め切りました').waitFor()
  assert.ok(await staff.getByRole('button', { name: '5日: 休み必須', exact: true }).isDisabled())
  await admin.getByRole('radio', { name: 'できれば休み' }).click()
  await admin.getByRole('button', { name: '技士 花子 5日: 休み必須' }).click()
  await staff.getByRole('button', { name: '5日: できれば休み', exact: true }).waitFor()
  // スマホの幅では1人ずつ入れる。一覧の欄を押しても変わらず、その人のカレンダーが開く
  await admin.setViewportSize({ width: 390, height: 800 })
  await admin.getByRole('button', { name: '一覧' }).click()
  await admin.getByRole('button', { name: '技士 太郎 8日: なし' }).click()
  assert.equal(await admin.getByLabel('希望を入れる人').locator('option:checked').innerText(), '技士 太郎（未入力）')
  await admin.getByRole('button', { name: '前の人' }).click()
  await admin.getByRole('button', { name: '技士 花子 5日: できれば休み（休み希望 1名）' }).click()
  await admin.getByRole('radio', { name: '休み必須' }).click()
  await admin.getByRole('button', { name: '技士 花子 5日: なし' }).click()
  await staff.getByRole('button', { name: '5日: 休み必須', exact: true }).waitFor()
  await admin.getByRole('radio', { name: 'できれば休み' }).click()
  await admin.getByRole('button', { name: '技士 花子 5日: 休み必須' }).click()
  await staff.getByRole('button', { name: '5日: できれば休み', exact: true }).waitFor()
  await admin.setViewportSize({ width: 1280, height: 720 })

  await staff.goto(`${URL_}/members`)
  await staff.getByText('このページを開く権限がありません').waitFor()

  // シフトの作成。公開するまでスタッフには見えない
  await openStaff(admin, '習熟度')
  for (const name of ['技士 花子', '技士 太郎']) {
    await admin.getByRole('button', { name: `${name} 透析: 担当なし` }).click()
    await admin.getByRole('button', { name: `${name} 透析: 1 見習い` }).click()
    await admin.getByRole('button', { name: `${name} 透析: 2 単独可` }).click()
    await admin.getByRole('button', { name: `${name} 透析: 3 責任者` }).waitFor()
    await admin.getByLabel(`${name} 当直に入る`).check()
    await admin.getByLabel(`${name} オンコールに入る`).check()
  }
  await admin.getByRole('link', { name: 'シフト作成' }).click()
  await staff.goto(`${URL_}/shifts/${month}`)
  await staff.getByText('まだ公開されていません').waitFor()
  await admin.getByRole('button', { name: '自動作成' }).click()
  await admin.getByText('作成しました').waitFor({ timeout: 60_000 })
  assert.equal(await admin.getByText(/^違反:/).count(), 0)
  assert.equal(await staff.getByText('まだ公開されていません').count(), 1)
  const publish = admin.getByRole('dialog', { name: /として公開/ })
  await admin.getByRole('button', { name: '公開する' }).click()
  await publish.getByText('第1版として公開').waitFor()
  await publish.getByRole('button', { name: '公開する' }).click()
  await publish.waitFor({ state: 'detached' })
  await admin.getByRole('button', { name: 'ほかの操作' }).click()
  await admin.getByRole('button', { name: 'スタッフへの案内文' }).click()
  assert.match(await admin.getByLabel('案内文', { exact: true }).textContent() ?? '', /シフトを公開しました（第1版）/)
  await admin.getByRole('dialog').getByRole('button', { name: '閉じる' }).click()
  await deliver(FID, 'published')
  assert.match(pushed.at(-1)!.body, /シフトが公開されました/)
  const own = staff.getByRole('region', { name: '自分のシフト' })
  await own.waitFor()
  await own.getByText('当直', { exact: true }).first().waitFor()

  // 希望どおりになったかと、日付を押したときのメンバー
  await own.getByText(/希望どおり \d\/3日/).waitFor()
  const onDuty = own.getByRole('button').filter({ has: staff.getByText('当直', { exact: true }) }).first()
  await onDuty.click()
  await staff.getByRole('region', { name: '選んだ日のメンバー' }).getByText(/技士 (花子|太郎)/).first().waitFor()
  await onDuty.click()
  // カレンダーに取り込むファイル
  await staff.getByRole('button', { name: 'カレンダーに入れる' }).click()
  await staff.getByText('この月だけをファイルで取り込む').click()
  const [ics] = await Promise.all([staff.waitForEvent('download'), staff.getByRole('button', { name: /の予定をファイルに保存/ }).click()])
  assert.match(ics.suggestedFilename(), /\.ics$/)
  assert.match(await readFile(await ics.path(), 'utf8'), /^BEGIN:VCALENDAR\r\n[^]+SUMMARY:[^]+END:VCALENDAR\r\n$/)

  // 登録用のURL。ログインしていない相手にも、本人の予定だけを返す
  await staff.getByRole('button', { name: '登録用のURLを作る' }).click()
  const feedUrl = await staff.getByLabel('登録用のURL').inputValue()
  const feed = async (url = feedUrl) => (await calendarFeed(getFirestore(firebase), new URL(url).pathname, thisMonth()))
  const calendarBefore = await feed()
  assert.equal(calendarBefore.status, 200)
  assert.match(calendarBefore.body, /SUMMARY:.*当直/)

  // 手直しは、改めて公開するまでスタッフに見えない
  const before = await own.innerText()
  await admin.getByRole('button', { name: /^技士 花子 20日:/ }).click()
  const dialog = admin.getByRole('dialog')
  if (await dialog.getByText('当直明けです').count()) {
    await dialog.getByRole('button', { name: '閉じる' }).click()
    await admin.getByRole('button', { name: /^技士 花子 19日:/ }).click()
  }
  const works = await dialog.getByRole('button', { name: '勤務なし' }).getAttribute('aria-pressed') === 'false'
  await dialog.getByRole('button', { name: works ? '勤務なし' : /^透析/ }).click()
  await dialog.getByRole('button', { name: '決定' }).click()
  await admin.getByText('未公開の変更あり').waitFor()
  assert.equal(await own.innerText(), before)
  // 手直しで責任者がいない日ができたので、公開の前に確認される
  await admin.getByRole('button', { name: '変更を公開' }).click()
  await publish.getByText('違反が1件').waitFor()
  await publish.getByText('人手が足りない所があります').waitFor()
  await publish.getByText(new RegExp(`^${monthLabel(month)}を第2版として公開$`)).waitFor()
  await publish.getByText(/予定が変わる人（1名）: 技士 花子/).waitFor()
  await publish.getByLabel(/ひとこと/).fill('急な欠員のため')
  if (shots) await admin.screenshot({ path: `${shots}/publish.png` })
  await publish.getByRole('button', { name: '公開する' }).click()
  await admin.getByText('第2版 公開中').waitFor()
  await deliver(FID, 'published')
  assert.match(pushed.at(-1)!.body, /あなたの予定が\d日変わりました/)
  assert.notEqual((await feed()).body, calendarBefore.body)
  staff.once('dialog', (d) => void d.accept())
  await staff.getByRole('button', { name: 'URLを作り直す' }).click()
  for (let i = 0; i < 50 && await staff.getByLabel('登録用のURL').inputValue() === feedUrl; i++) await staff.waitForTimeout(100)
  assert.equal((await feed()).status, 404)
  assert.equal((await feed(await staff.getByLabel('登録用のURL').inputValue())).status, 200)
  await staff.getByRole('button', { name: 'iPhone' }).click()
  await staff.getByText('照会カレンダーを追加').waitFor()
  if (shots) {
    await staff.setViewportSize({ width: 390, height: 900 })
    await staff.screenshot({ path: `${shots}/calendar.png` })
    await staff.setViewportSize({ width: 1280, height: 720 })
  }
  await staff.getByRole('dialog').getByRole('button', { name: '閉じる' }).click()

  // チャットへの投稿先
  await openSettings(admin, '通知')
  await admin.getByLabel('投稿用のURL').fill('https://example.com/hook')
  await admin.getByRole('button', { name: '追加' }).click()
  await admin.getByText('投稿用のURLを入れてください').waitFor()
  await admin.getByLabel('投稿用のURL').fill('https://hooks.slack.com/services/T/B/secret1234')
  await admin.getByRole('button', { name: '追加' }).click()
  await admin.getByText('Slack（…1234）').waitFor()
  await admin.getByRole('button', { name: '試しに投稿する' }).click()
  await deliver(FID, 'test')
  await admin.getByText('Slack: 投稿しました').waitFor()
  await admin.getByText('端末 1台').first().waitFor()
  if (shots) await admin.screenshot({ path: `${shots}/notify.png`, fullPage: true })
  await admin.getByRole('link', { name: 'シフト作成' }).click()
  for (let i = 0; i < 50 && await own.innerText() === before; i++) await staff.waitForTimeout(100)
  assert.notEqual(await own.innerText(), before)
  // スタッフには、変わった日と前後の予定が見える
  const log = staff.getByRole('region', { name: '公開後の変更' })
  await log.getByText('急な欠員のため').waitFor()
  await log.getByText(/^(19|20)日: .+ → /).first().waitFor()
  await own.getByText('変', { exact: true }).first().waitFor()
  await staff.getByRole('link', { name: 'ホーム' }).click()
  await staff.getByText(/自分の予定が\d日変更/).waitFor()
  // スマホでは、メニューが下に出る。残りは「その他」を押すと開き、Escキーで閉じる
  await staff.setViewportSize({ width: 390, height: 900 })
  assert.deepEqual(await staff.getByRole('navigation').getByRole('link').allInnerTexts(), ['ホーム', 'シフト', '希望'])
  if (shots) await staff.screenshot({ path: `${shots}/home.png`, fullPage: true })
  await staff.getByRole('button', { name: 'その他' }).click()
  await staff.getByRole('button', { name: 'ログアウト' }).waitFor()
  if (shots) await staff.screenshot({ path: `${shots}/more.png` })
  await staff.keyboard.press('Escape')
  assert.equal(await staff.getByRole('button', { name: 'ログアウト' }).count(), 0)
  await staff.setViewportSize({ width: 1280, height: 720 })
  await staff.getByRole('button', { name: 'アカウント' }).click()
  await staff.getByRole('button', { name: 'ログアウト' }).waitFor()
  await staff.goto(`${URL_}/shifts/${month}`)
  // 前の版を見て、下書きに戻す。公開中のシフトは変わらない
  admin.on('dialog', (d) => void d.accept())
  await admin.getByRole('button', { name: 'ほかの操作' }).click()
  if (shots) await admin.screenshot({ path: `${shots}/menu.png` })
  await admin.getByRole('button', { name: '公開した版（2）' }).click()
  const list = admin.getByRole('dialog', { name: '公開した版' })
  await list.getByRole('button', { name: '第1版を見る' }).click()
  await list.getByText(/今の下書きと違う日です/).waitFor()
  if (shots) await admin.screenshot({ path: `${shots}/versions.png`, fullPage: true })
  await list.getByRole('button', { name: 'この版を下書きに戻す' }).click()
  await list.getByText('今の下書きと同じです').waitFor()
  await list.getByRole('button', { name: '閉じる', exact: true }).click()
  await admin.getByText('未公開の変更あり').waitFor()
  assert.notEqual(await own.innerText(), before)
  // 1人では入れ替えが成り立たない日もあるので、ここでは欄が開くことだけを見る（計算は versions.test.ts）
  await admin.getByRole('button', { name: /^技士 花子 24日:/ }).click()
  await dialog.getByText('本人の希望: なし').waitFor()
  await dialog.getByRole('button', { name: '閉じる' }).click()
  await staff.getByRole('button', { name: 'ほかの操作' }).click()
  const [download] = await Promise.all([staff.waitForEvent('download'), staff.getByRole('button', { name: 'CSV' }).click()])
  assert.match(await readFile(await download.path(), 'utf8'), /"技士 花子",/)
  if (shots) {
    await staff.setViewportSize({ width: 390, height: 900 })
    await own.getByRole('button', { name: /^20 / }).click()
    await staff.screenshot({ path: `${shots}/shifts.png`, fullPage: true })
    await staff.setViewportSize({ width: 1280, height: 720 })
  }

  // 通知の合図だけが失敗しても、公開に失敗したようには見せない（バックアップから戻し、版の番号が重なったとき）
  await getFirestore(firebase).doc(`facilities/${FID}/notices/published_${month}_3`).set({ type: 'published', month, version: 3, createdAt: new Date(), startedAt: new Date() })
  await admin.getByRole('button', { name: '変更を公開' }).click()
  await publish.getByRole('button', { name: '公開する' }).click()
  await admin.getByText('保存は終わりましたが、スタッフに通知できませんでした').waitFor()
  await admin.getByText('第3版 公開中').waitFor()

  // 変更の画面を開いたまま「戻る」を押しても、別の月に持ち越さない
  await admin.getByRole('button', { name: '次の月' }).click()
  await admin.getByRole('button', { name: '自動作成' }).waitFor()
  await admin.getByRole('button', { name: '前の月' }).click()
  await admin.getByRole('button', { name: /^技士 花子 28日:/ }).click()
  await dialog.waitFor()
  await admin.goBack()
  await admin.getByRole('button', { name: '自動作成' }).waitFor()
  assert.equal(await dialog.count(), 0)

  // 権限の変更は、相手の画面にすぐ反映される

  // AIとの接続: 管理者が許可するまで、スタッフには出ない。許可すると、本人の権限でつながる
  const verifier = 'v'.repeat(43)
  const connectUrl = `${URL_}/connect?${new URLSearchParams({ response_type: 'code', client_id: AI, redirect_uri: CALLBACK, state: 's', resource: `${URL_}/mcp`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`
  assert.equal(await staff.getByRole('link', { name: 'AIとの接続' }).count(), 0)
  await staff.goto(connectUrl)
  await staff.getByRole('button', { name: '許可する' }).click()
  await staff.getByText('この病院では、AIとの接続が許可されていません').waitFor()
  await openSettings(admin, 'AIとの接続')
  await admin.getByLabel('この病院のメンバー全員に、AIとの接続を許可する').check()
  await admin.getByLabel('接続先のURL').waitFor()
  if (shots) await admin.screenshot({ path: `${shots}/ai-cloud.png`, fullPage: true })
  await staff.goto(connectUrl)
  await staff.getByText('claude.ai が、テスト病院のシフトに').waitFor()
  assert.equal(await staff.getByText('シフトの下書きを作り').count(), 0)
  if (shots) await staff.screenshot({ path: `${shots}/connect.png`, fullPage: true })
  await staff.getByRole('button', { name: '許可する' }).click()
  await staff.getByText('AIの画面').waitFor()
  const code = new URL(staff.url()).searchParams.get('code')!
  const tokens = await (await handle(new Request(`${URL_}/oauth/token`, { method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: AI, redirect_uri: CALLBACK }) }))).json() as { access_token: string }
  const ask = async () => (await handle(new Request(`${URL_}/mcp`, { method: 'POST',
    headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_schedule', arguments: { month, whose: 'me' } } }) }))).text()
  assert.match(await ask(), /技士 花子/)
  await staff.goto(`${URL_}/ai`)
  await staff.getByRole('region', { name: '接続中のAI' }).getByRole('button', { name: '取り消す' }).click()
  await staff.getByText('ありません。').waitFor()
  assert.match(await ask(), /invalid_token/)
  await staff.goto(`${URL_}/shifts/${month}`)

  await openSettings(admin, 'メンバーと招待')
  const row = admin.getByRole('region', { name: 'メンバー' }).locator('div', { hasText: 'hanako@example.com' })
  await row.getByLabel('権限').selectOption('scheduler')
  await staff.getByRole('navigation').getByRole('link', { name: 'スタッフ' }).click()
  await staff.getByLabel('技士 太郎の氏名').waitFor()
  await staff.getByRole('link', { name: '設定', exact: true }).click()
  await staff.getByRole('link', { name: '勤務の条件' }).waitFor()
  assert.equal(await staff.getByRole('link', { name: 'メンバーと招待' }).count(), 0)

  // 除名すると見られなくなる
  await row.getByRole('button', { name: '外す' }).click()
  await staff.getByText('まだ病院に参加していません').waitFor()
  // ログアウトすると、この端末の登録も消える
  await staff.getByRole('button', { name: 'ログアウト' }).click()
  await staff.getByRole('button', { name: 'Googleで続ける' }).waitFor()
  assert.equal((await devices.doc(phone).get()).exists, false)

  // 2つの病院に所属する人が別の端末でログインすると、病院名から選べる
  const { id: second } = await registerFacility({ projectId: PROJECT, token: 'owner', host: 'http://127.0.0.1:18180' }, '第二病院', 'nobody@example.com')
  const { documents } = await (await fetch(`${DOCS}/facilities/${FID}/members`, { headers: { Authorization: 'Bearer owner' } })).json() as
    { documents: { fields: { uid: { stringValue: string }; email: { stringValue: string } } }[] }
  const account = documents.find((d) => d.fields.email.stringValue === 'owner@example.com')!
  await seed(`facilities/${second}/members/${account.fields.uid.stringValue}`, account.fields)
  const other = await open('other')
  await other.goto(URL_)
  await other.getByLabel('メールアドレス').fill('owner@example.com')
  await other.getByLabel('パスワード').fill('Passw0rd!x')
  await other.getByRole('button', { name: 'ログイン', exact: true }).click()
  await other.getByRole('button', { name: 'テスト病院' }).waitFor()
  await other.getByRole('button', { name: '第二病院' }).click()
  await other.getByRole('heading', { name: '第二病院' }).waitFor()

  // 書き出したファイルを別の病院に読み込む。前の内容は先にダウンロードされる
  await openSettings(admin, 'データ')
  const [file] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: 'ファイルに保存' }).click()])
  assert.match(file.suggestedFilename(), /^シフト作成_テスト病院_\d{8}\.json$/)
  other.on('dialog', (d) => d.accept())
  await openSettings(other, 'データ')
  await other.getByLabel('読み込むファイル').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await other.getByText('このアプリのデータファイルではありません').waitFor()
  await other.getByLabel('読み込むファイル').setInputFiles(await file.path())
  await other.getByText('スタッフ2名、部門1、').waitFor()
  if (shots) await other.screenshot({ path: `${shots}/data.png`, fullPage: true })
  await Promise.all([other.waitForEvent('download'), other.getByRole('button', { name: '置き換える' }).click()])
  await other.getByText('読み込みました').waitFor()
  await other.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await other.getByLabel('技士 太郎の氏名').waitFor()

  // 病院の停止
  await seed(`facilities/${FID}`, { name: { stringValue: 'テスト病院' }, suspended: { booleanValue: true } })
  await admin.goto(`${URL_}/staff`)
  await admin.getByText('この病院の利用は停止されています').waitFor()
  await oidcDone
  assert.deepEqual(failures, [])
  console.log('cloud: ok')
} catch (e) {
  if (shots) {
    await admin.screenshot({ path: `${shots}/fail-admin.png` })
    await staff.screenshot({ path: `${shots}/fail-staff.png` })
  }
  console.error('admin:', await admin.locator('body').innerText(), '\nstaff:', await staff.locator('body').innerText(), failures, '\noidc:', await oidc.locator('body').innerText())
  console.error(e)
  process.exitCode = 1
} finally {
  // 画面のないEdgeは、閉じる処理が返らないことがある。結果はもう出ているので、待ちすぎない
  await Promise.race([browser.close().then(() => server.close()), new Promise((r) => setTimeout(r, 10_000))])
  process.exit()
}
