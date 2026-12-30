// 紹介ページ（site/）の画像を、デモの架空データで撮り直す。使い方: npm run build && node scripts/site-shots.ts
// images/requests.png だけは、SHOTS=<フォルダ> npm run test:emulator で撮れる my-requests.png を使う
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'

const dir = await mkdtemp(path.join(tmpdir(), 'medical-shift-'))
const app = await _electron.launch({ args: ['electron/main.js', `--user-data-dir=${dir}`, '--force-device-scale-factor=2'] })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  const size = (w: number, h: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [w, h])
  const click = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click()
  const to = (name: string) => `site/images/${name}.png`

  // 初期設定の会話
  await size(760, 760)
  await page.getByRole('link', { name: '初期設定を始める' }).click()
  await click('総合病院')
  for (const text of ['担当する部門はどれですか', '平日は、各部門に何名必要ですか']) {
    await page.getByText(text).waitFor()
    if (text.startsWith('担当')) await click('次へ')
  }
  await page.waitForTimeout(800)
  await page.getByRole('main').screenshot({ path: to('setup') })

  // 自動作成
  await page.goto('app://local/#/demo')
  await page.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await size(1400, 1500)
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByText('スタッフ08', { exact: true }).first().waitFor()
  const box = (await page.locator('table').first().boundingBox())!
  const last = (await page.locator('table').first().locator('tbody tr').nth(7).boundingBox())!
  await page.screenshot({ path: to('skills'), clip: { x: box.x, y: box.y, width: Math.min(box.width, 760), height: last.y + last.height - box.y } })
  await page.getByRole('link', { name: 'シフト作成' }).click()
  await click('自動作成')
  await page.getByText('作成しました').waitFor({ timeout: 90_000 })
  if (await page.getByText(/^違反:/).count()) throw new Error('違反のある案になりました。撮り直してください')
  await page.addStyleTag({ content: 'div:has(> table.schedule) { overflow: visible !important; max-height: none !important }' }) // 端が枠で切れないようにする
  await page.locator('table.schedule').screenshot({ path: to('schedule') })

  // 印刷
  await page.emulateMedia({ media: 'print' })
  await size(1123, 794) // A4横
  await page.waitForTimeout(500)
  await page.screenshot({ path: to('print') })
  await page.emulateMedia({ media: 'screen' })
  await size(1400, 1500)

  // 手直し
  await page.getByRole('button', { name: /^スタッフ04 20日:/ }).click()
  await page.getByRole('dialog').screenshot({ path: to('edit') })
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
