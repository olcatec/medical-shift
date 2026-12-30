// ビルド済みの検証画面を Edge と Electron で動かす。使い方: npm run build && node scripts/verify-app.ts [画像の出力先]
import { _electron, chromium, type Page } from 'playwright'
import { preview } from 'vite'

const shots = process.argv[2]

async function drive(name: string, page: Page) {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await page.getByRole('button', { name: '自動作成' }).click()
  const status = page.locator('#status')
  await page.waitForSelector('#status[data-state="done"], #status[data-state="error"]', { timeout: 80_000 })
  const attrs = await status.evaluate((e) => ({ ...(e as HTMLElement).dataset }))
  console.log(name, (await status.innerText()).trim(), JSON.stringify(attrs), failures)
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })
  if (attrs.state !== 'done' || attrs.errors !== '0' || failures.length) process.exitCode = 1
}

async function edge() {
  const server = await preview({ preview: { port: 4179, strictPort: true, host: '127.0.0.1' } })
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
    await page.goto('http://127.0.0.1:4179/')
    await drive('edge', page)
  } finally {
    await browser.close()
    await server.close()
  }
}

async function electron() {
  const app = await _electron.launch({ args: ['electron/main.js'] })
  try {
    await drive('electron', await app.firstWindow())
  } finally {
    await app.close()
  }
}

await Promise.all([edge(), electron()])
