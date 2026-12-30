// Electron版: 登録したデータが再起動後も残ることと、自動作成が動くこと
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'

const dir = await mkdtemp(path.join(tmpdir(), 'medical-shift-'))
const launch = async () => {
  const app = await _electron.launch({ args: ['electron/main.js', `--user-data-dir=${dir}`] })
  return { app, page: await app.firstWindow() }
}
let { app, page } = await launch()
try {
  await page.getByRole('navigation').getByRole('link', { name: 'スタッフ' }).click()
  assert.equal(await page.getByRole('link', { name: 'メンバーと招待' }).count(), 0)
  await page.getByLabel('追加するスタッフの氏名').fill('技士 一郎')
  await page.getByRole('button', { name: '追加' }).click()
  await page.getByLabel('技士 一郎の氏名').waitFor()
  await app.close()
  assert.match(await readFile(path.join(dir, 'data.json'), 'utf8'), /技士 一郎/)

  ;({ app, page } = await launch())
  await page.getByRole('navigation').getByRole('link', { name: 'スタッフ' }).click()
  await page.getByLabel('技士 一郎の氏名').waitFor()

  await page.goto('app://local/#/demo')
  await page.getByRole('button', { name: '自動作成' }).click()
  const status = page.locator('#status[data-state="done"], #status[data-state="error"]')
  await status.waitFor({ timeout: 90_000 })
  assert.equal(await status.getAttribute('data-state'), 'done')
  assert.equal(await status.getAttribute('data-errors'), '0')
  console.log('electron: ok', (await status.innerText()).trim())
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
