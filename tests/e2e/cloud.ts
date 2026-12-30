// Firebase版: 最初の管理者の登録から、招待・承認・権限変更・除名・停止まで。エミュレータの中で動かす
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'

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
const admin = await open('admin'), staff = await open('staff')
try {
  await seed(`facilities/${FID}`, { name: { stringValue: 'テスト病院' }, suspended: { booleanValue: false } })
  await seed(`ownerInvites/${FID}`, { email: { stringValue: 'owner@example.com' }, facilityName: { stringValue: 'テスト病院' } })

  // 最初の管理者: メール確認が済むまでは管理者になれない
  await admin.goto(URL_)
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
  await staff.getByText('休暇希望の入力とシフトの閲覧は準備中です').waitFor()
  assert.equal(await staff.getByRole('navigation').getByRole('link').count(), 0)
  await staff.goto(`${URL_}/members`)
  await staff.getByText('このページを開く権限がありません').waitFor()

  // 権限の変更は、相手の画面にすぐ反映される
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
  assert.deepEqual(failures, [])
  console.log('cloud: ok')
} catch (e) {
  if (shots) {
    await admin.screenshot({ path: `${shots}/fail-admin.png` })
    await staff.screenshot({ path: `${shots}/fail-staff.png` })
  }
  console.error('admin:', await admin.locator('body').innerText(), '\nstaff:', await staff.locator('body').innerText(), failures)
  throw e
} finally {
  await browser.close()
  await server.close()
}
