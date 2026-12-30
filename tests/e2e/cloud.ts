// Firebase版: 最初の管理者の登録から、招待・承認・権限変更・除名・停止まで。エミュレータの中で動かす
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'
import { addMonths, thisMonth } from '../../src/domain/calendar.ts'

const PROJECT = 'demo-medical-shift'
const FID = 'hospitalA'
const DOCS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`
const URL_ = 'http://127.0.0.1:4180'
const shots = process.env.SHOTS

/** 権限ルールを通さずに書き込む（運営者の操作の代わり） */
async function seed(path: string, fields: object) {
  const res = await fetch(`${DOCS}/${path}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
  })
  assert.ok(res.ok, await res.text())
}
async function verifyEmail(email: string) {
  const res = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)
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
try {
  await seed(`facilities/${FID}`, { name: { stringValue: 'テスト病院' }, suspended: { booleanValue: false } })
  await seed(`ownerInvites/${FID}`, { email: { stringValue: 'owner@example.com' }, facilityName: { stringValue: 'テスト病院' } })

  const oidcDone = oidcLogin()
  oidcDone.catch(() => {}) // 失敗は最後の await で報告する

  // 最初の管理者: メール確認が済むまでは管理者になれない
  await admin.goto(URL_)
  assert.equal(await admin.getByRole('button', { name: 'テストIDで続ける' }).count(), 0)
  await signUp(admin, 'owner@example.com')
  await admin.getByText('まだ病院に参加していません').waitFor()
  assert.equal(await admin.getByRole('button', { name: '管理者として始める' }).count(), 0)
  await admin.getByRole('button', { name: '確認しました' }).click()
  await admin.getByRole('alert').waitFor()
  await verifyEmail('owner@example.com')
  await admin.getByRole('button', { name: '確認しました' }).click()
  await admin.getByRole('button', { name: '管理者として始める' }).click()

  // スタッフの登録と招待
  await admin.getByRole('link', { name: 'スタッフ', exact: true }).first().click()
  for (const name of ['技士 花子', '技士 太郎']) {
    await admin.getByLabel('追加するスタッフの氏名').fill(name)
    await admin.getByRole('button', { name: '追加' }).click()
    await admin.getByLabel(`${name}の氏名`).waitFor()
  }
  await admin.getByRole('link', { name: 'メンバーと招待' }).click()
  await admin.getByRole('button', { name: '招待リンクを作成' }).click()
  const link = await admin.getByRole('textbox', { name: '招待リンク' }).inputValue()

  // スタッフ: 招待リンクから申請
  await staff.goto(link)
  await signUp(staff, 'hanako@example.com')
  await staff.getByLabel('氏名').fill('技士 花子')
  await staff.getByRole('button', { name: '参加を申請' }).click()
  await staff.getByText('申請しました').waitFor()

  // 承認: 同じ氏名のスタッフが自動で選ばれる
  const request = admin.getByRole('region', { name: '参加申請' })
  await request.waitFor()
  assert.equal(await request.getByLabel('対応するスタッフ').locator('option:checked').innerText(), '技士 花子')
  if (shots) await admin.screenshot({ path: `${shots}/members.png`, fullPage: true })
  await request.getByRole('button', { name: '承認' }).click()
  await staff.getByText('参加しました').waitFor()
  await staff.getByRole('button', { name: '開く' }).click()
  await staff.getByText('現在、募集中の月はありません').waitFor()
  assert.deepEqual(await staff.getByRole('navigation').getByRole('link').allInnerTexts(), ['自分の希望'])

  // 募集を始めると、スタッフの画面に出る
  await admin.getByRole('link', { name: '休暇希望' }).click()
  await admin.getByRole('button', { name: '募集を始める' }).click()
  assert.match(await admin.getByLabel('案内文').innerText(), new RegExp(`/my-requests/${month}`))
  await staff.getByRole('main').getByRole('link').first().click()

  // 提出するまでは管理者に見えない
  await staff.getByRole('button', { name: '5日: なし', exact: true }).click()
  await staff.getByRole('button', { name: '6日: なし', exact: true }).click()
  await staff.getByRole('button', { name: '6日: 休み必須', exact: true }).click()
  await staff.getByText('未提出の変更があります').waitFor()
  await admin.getByText('未入力 2名').waitFor()
  await staff.getByRole('button', { name: '提出' }).click()
  await staff.getByText('提出済みです').waitFor()
  await admin.getByRole('button', { name: '技士 花子 5日: 休み必須' }).waitFor()
  await admin.getByRole('button', { name: '技士 花子 6日: できれば休み' }).waitFor()
  await admin.getByText('未入力 1名: 技士 太郎').waitFor()
  if (shots) {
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
  await admin.getByRole('button', { name: '技士 花子 5日: 休み必須' }).click()
  await staff.getByRole('button', { name: '5日: できれば休み', exact: true }).waitFor()

  await staff.goto(`${URL_}/members`)
  await staff.getByText('このページを開く権限がありません').waitFor()

  // 権限の変更は、相手の画面にすぐ反映される
  await admin.getByRole('link', { name: 'メンバーと招待' }).click()
  const row = admin.getByRole('region', { name: 'メンバー' }).locator('div', { hasText: 'hanako@example.com' })
  await row.getByLabel('権限').selectOption('scheduler')
  await staff.getByRole('navigation').getByRole('link', { name: 'スタッフ' }).click()
  await staff.getByLabel('技士 太郎の氏名').waitFor()
  assert.equal(await staff.getByRole('link', { name: 'メンバーと招待' }).count(), 0)

  // 除名すると見られなくなる
  admin.on('dialog', (d) => d.accept())
  await row.getByRole('button', { name: '外す' }).click()
  await staff.getByText('まだ病院に参加していません').waitFor()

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
  throw e
} finally {
  await browser.close()
  await server.close()
}
