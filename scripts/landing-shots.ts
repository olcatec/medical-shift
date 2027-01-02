// 紹介ページ（LandingPage.vue）の画像を、デモの架空データで撮り直す。使い方: npm run build && node scripts/landing-shots.ts
// lp-requests.webp だけは、先に SHOTS=<フォルダ> npm run test:emulator で撮り、同じ SHOTS を付けて実行する
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'

const dir = await mkdtemp(path.join(tmpdir(), 'medical-shift-'))
const app = await _electron.launch({ args: ['electron/main.js', `--user-data-dir=${dir}`, '--force-device-scale-factor=2'] })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  const size = (w: number, h: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [w, h])
  async function save(name: string, png: Buffer) {
    const webp = await page.evaluate(async (base64) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]))
      const canvas = new OffscreenCanvas(image.width, image.height)
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer())
      return { base64: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')), size: `${image.width}x${image.height}` }
    }, png.toString('base64'))
    const data = Buffer.from(webp.base64, 'base64')
    await writeFile(`src/app/landing/lp-${name}.webp`, data)
    console.log(name, webp.size, `${Math.round(data.length / 1024)}KB`)
  }
  if (process.env.SHOTS) await save('requests', await readFile(path.join(process.env.SHOTS, 'my-requests.png')))

  // 自動作成
  await page.goto('app://local/#/demo')
  await page.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await size(1500, 1500)
  await page.getByRole('link', { name: 'シフト作成' }).click()
  await page.getByRole('button', { name: '自動作成', exact: true }).click()
  const cell = page.getByRole('button', { name: /^スタッフ04 20日:/ })
  await cell.waitFor({ timeout: 60_000 })
  if (await page.getByText(/^違反/).count()) throw new Error('違反のある案になりました。撮り直してください')
  const table = page.locator('table.schedule')
  await page.addStyleTag({ content: 'div:has(> table.schedule) { overflow: visible !important; max-height: none !important }' }) // 端が枠で切れないようにする
  const box = (await table.boundingBox())!, row = (await table.locator('tbody tr').nth(13).boundingBox())!
  await save('schedule', await page.screenshot({ clip: { ...box, height: row.y + row.height - box.y } }))

  // 印刷
  await page.emulateMedia({ media: 'print' })
  await size(1123, 794) // A4横
  await page.waitForTimeout(500)
  await save('print', await page.screenshot({ clip: { x: 0, y: 0, width: 1123, height: 550 } })) // 表と凡例まで
  await page.emulateMedia({ media: 'screen' })
  await size(1500, 1500)

  // 手直し
  await cell.click()
  await save('edit', await page.getByRole('dialog').screenshot())
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
