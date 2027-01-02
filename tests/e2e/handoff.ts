// 別のアプリも使うプロジェクト: 別のサイトからのログインの受け取り、専用のデータベース、本番と同じCSP。エミュレータの中で動かす
import assert from 'node:assert/strict'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { ownerLink, registerFacility } from '../../scripts/lib/bootstrap.ts'
import { CSP } from '../../scripts/lib/shared.ts'

const PROJECT = 'demo-medical-shift', HOST = '127.0.0.1:18180', URL_ = 'http://127.0.0.1:4181', SITE = 'https://id.example.jp'
process.env.FIRESTORE_EMULATOR_HOST = HOST
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19199'
const firebase = initializeApp({ projectId: PROJECT }), auth = getAuth(firebase)

const csp = CSP.replace("connect-src 'self'", `connect-src 'self' http://${HOST} http://127.0.0.1:19199`)
assert.notEqual(csp, CSP)
const server = await preview({ build: { outDir: 'dist-e2e' }, preview: { port: 4181, strictPort: true, host: '127.0.0.1', headers: { 'Content-Security-Policy': csp } } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
const page = await (await browser.newContext({ locale: 'ja-JP' })).newPage()
page.setDefaultTimeout(20_000)
const problems: string[] = []
page.on('pageerror', (e) => problems.push(e.message))
page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()) })
await page.addInitScript(() => addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true))

const config = { database: 'shift', handoff: { url: `${SITE}/auth/handoff`, label: 'テストID', mark: 'shift' } }
let served: object = config
await page.route('**/config.json', (r) => r.fulfill({ json: served }))
/** 相手のサイトの中継。ログイン済みの人の合鍵を、# の後ろに付けて戻す */
let uid = '', mark = 'shift', forged = false
await page.route(`${SITE}/**`, async (r) => {
  const q = new URL(r.request().url()).searchParams
  assert.equal(q.get('return'), `${URL_}/auth/callback/`)
  assert.match(q.get('state')!, /^[\w-]{16,100}$/)
  const token = await auth.createCustomToken(uid, { sl: mark })
  await r.fulfill({ status: 302, headers: { location: `${q.get('return')}#${new URLSearchParams({ token, state: forged ? 'x'.repeat(36) : q.get('state')! })}` } })
})
const login = page.getByRole('button', { name: 'テストIDでログイン' })

try {
  const email = 'handoff@example.com'
  uid = (await auth.createUser({ email, emailVerified: true })).uid
  const owner = await registerFacility({ projectId: PROJECT, database: 'shift', token: 'owner', host: `http://${HOST}` }, '受け渡し病院', email)

  // ログインの用意ができるまでは、デモだけを使える。新しいアカウントも作らせない
  served = { database: 'shift' }
  await page.goto(URL_)
  await page.getByText('ログインは準備中です').waitFor()
  assert.equal(await page.getByLabel('メールアドレス').count(), 0)

  // 紹介ページは、トップを開いた人にだけ出す。デモを終えると戻ってくる
  served = { ...config, landing: { contact: 'https://example.com/contact' } }
  const intro = page.getByRole('heading', { name: '来月のシフト、' })
  await page.goto(URL_)
  await intro.waitFor()
  assert.equal(await page.getByRole('link', { name: '導入を相談する' }).getAttribute('href'), 'https://example.com/contact')
  await page.getByRole('link', { name: 'デモを試す' }).first().click()
  await page.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await page.getByRole('button', { name: 'デモを終える' }).click()
  await intro.waitFor()
  for (const path of ['/shifts', '/?login']) {
    await page.goto(URL_ + path)
    await login.waitFor()
    assert.equal(await intro.count(), 0)
  }

  // 問い合わせ。ここの権限ルールでは断られるので、送れなかったと伝え、書いた内容を残す
  served = { ...config, landing: { contact: 'form', privacy: `${SITE}/privacy` } }
  await page.goto(URL_)
  await page.getByRole('link', { name: 'お問い合わせ' }).click()
  await page.getByText('使い方', { exact: true }).click()
  await page.getByLabel('お名前').fill('山田')
  await page.getByLabel('メールアドレス').fill('contact@example.com')
  await page.getByLabel('内容').fill('相談です')
  await page.getByRole('button', { name: '送信する' }).click()
  await page.getByText('送信できませんでした').waitFor()
  assert.equal(await page.getByLabel('内容').inputValue(), '相談です')
  assert.equal(await page.getByLabel('使い方').isChecked(), true)
  served = config

  // 別人が作った合鍵や、ほかのサイト宛ての合鍵では入れない
  await page.goto(URL_)
  assert.equal(await page.getByRole('button', { name: 'Googleで続ける' }).count(), 0)
  forged = true
  await login.click()
  await page.getByText('ログインできませんでした').waitFor()
  assert.equal(page.url(), `${URL_}/auth/callback/`)
  forged = false
  mark = 'other'
  await page.getByRole('link', { name: 'もう一度ログインする' }).click()
  await login.click()
  await page.waitForURL(`${URL_}/`)
  await login.waitFor()
  mark = 'shift'

  // 管理者用のリンクから始め、ログインのあとに同じ場所へ戻る。メールアドレスの確認も引き継ぐ
  await page.goto(ownerLink(URL_, owner))
  await login.click()
  await page.getByText('「受け渡し病院」の管理者になります').waitFor()
  assert.equal(page.url(), ownerLink(URL_, owner))
  await page.getByRole('button', { name: '管理者として始める' }).click()
  await page.getByRole('button', { name: '開く' }).click()
  await page.getByRole('heading', { name: '受け渡し病院' }).waitFor()
  await page.reload()
  await page.getByRole('heading', { name: '受け渡し病院' }).waitFor()

  // 使うのは専用のデータベースだけ
  assert.ok((await getFirestore(firebase, 'shift').doc(`facilities/${owner.id}/members/${uid}`).get()).exists)
  assert.ok(!(await getFirestore(firebase).doc(`facilities/${owner.id}/members/${uid}`).get()).exists)

  // 受け付けている間は、初めての人が自分で病院を登録し、初期設定に進める
  const shift = getFirestore(firebase, 'shift')
  await shift.doc('platform/signup').set({ open: true })
  served = { ...config, landing: {} }
  uid = (await auth.createUser({ email: 'new@example.com', emailVerified: true })).uid
  await page.getByRole('button', { name: 'アカウント' }).click()
  await page.getByRole('button', { name: 'ログアウト' }).click()
  await page.goto(URL_)
  await page.getByRole('button', { name: '病院を登録して始める' }).click()
  await page.getByRole('heading', { name: 'まだ病院に参加していません' }).waitFor()
  await page.getByRole('button', { name: '病院を登録して始める' }).click()
  await page.getByLabel('病院・施設の名前').fill('自分で登録した病院')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.getByRole('heading', { name: '自分で登録した病院' }).waitFor()
  await page.getByRole('link', { name: '初期設定を始める' }).waitFor()
  const signup = (await shift.doc(`signups/${uid}`).get()).data()!
  assert.equal((await shift.doc(`facilities/${signup.facilityId}/members/${uid}`).get()).get('role'), 'admin')

  // 本番のCSPのまま、自動作成（WASMとWorker）も動く
  await page.goto(`${URL_}/demo`)
  // 読み込み中は、左上の「シフト作成」（ホームへ戻るリンク）のほうを押してしまう
  await page.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await page.getByRole('link', { name: 'シフト作成' }).click()
  await page.getByRole('button', { name: '自動作成' }).click()
  await page.getByRole('button', { name: /^スタッフ30 1日:/ }).waitFor({ timeout: 90_000 })
  assert.deepEqual(problems, [])
  // 許していない送り先には、本当に送れない
  assert.equal(await page.evaluate(() => fetch('https://example.com/').then(() => '送れた', () => '送れない')), '送れない')
  assert.equal(problems.length > 0, true)
  console.log('handoff: ok')
} catch (e) {
  console.error(page.url(), await page.locator('body').innerText(), problems)
  console.error(e)
  process.exitCode = 1
} finally {
  await Promise.race([browser.close().then(() => server.close()), new Promise((r) => setTimeout(r, 10_000))])
  process.exit()
}
