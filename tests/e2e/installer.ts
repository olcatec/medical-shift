// インストール → 更新 → アンインストールを、本物のインストーラーで確かめる。
// 実行したPCにアプリを入れて消すため、使い捨てのCI環境でだけ動かす
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright'
import { keygen, manifest } from '../../scripts/release.ts'

if (process.env.CI !== 'true') throw new Error('PCの環境を変えるため、CIでだけ実行できます')
const PORT = 4190, DEBUG = 9333
const base = `http://127.0.0.1:${PORT}`
const installed = path.join(process.env.LOCALAPPDATA!, 'Programs', 'medical-shift')
const exe = path.join(installed, 'medical-shift.exe')
const userData = path.join(process.env.APPDATA!, 'medical-shift')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(what: string, ok: () => boolean | Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) if (await ok()) return
  throw new Error(`時間内に終わりませんでした: ${what}`)
}
const run = (file: string, args: string[], env = {}) => new Promise<void>((resolve, reject) => {
  spawn(file, args, { stdio: 'inherit', env: { ...process.env, ...env } })
    .on('error', reject).on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(file)}: ${code}`))))
})

// 古い版と新しい版を作る。圧縮はテストの対象ではないため省く
const keys = keygen()
const pack = (version: string) => run(process.execPath, ['scripts/package.ts'], {
  PACKAGE_VERSION: version, PACKAGE_DIR: `release/test-${version}`, PACKAGE_COMPRESSION: 'store', UPDATE_URL: `${base}/latest.json`, UPDATE_PUBLIC_KEY: keys.publicKey })
await Promise.all([pack('0.1.0'), pack('0.1.1')])
const setup = (v: string) => path.resolve(`release/test-${v}/medical-shift-setup-${v}.exe`)

const installer = readFileSync(setup('0.1.1'))
const sign = (privateKey: string) => manifest({ version: '0.1.1', url: `${base}/setup.exe`, installer, notes: 'テスト用の更新', privateKey })
let latest = sign(keygen().privateKey) // はじめは、別の鍵で署名した偽の更新を配る
const requests: { url: string; headers: object }[] = []
const server = createServer((req, res) => {
  requests.push({ url: req.url!, headers: req.headers })
  res.end(req.url === '/setup.exe' ? installer : latest)
}).listen(PORT, '127.0.0.1')

const start = async () => {
  spawn(exe, [`--remote-debugging-port=${DEBUG}`], { detached: true, stdio: 'ignore' }).unref()
  await until('起動', () => fetch(`http://127.0.0.1:${DEBUG}/json/version`).then((r) => r.ok, () => false))
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG}`)
  const context = browser.contexts()[0]!
  const page = context.pages()[0] ?? await context.waitForEvent('page')
  page.setDefaultTimeout(30_000)
  return { browser, page }
}
const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq medical-shift.exe'], { encoding: 'utf8' }).includes('medical-shift.exe')
const version = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).trim()

try {
  await run(setup('0.1.0'), ['/S'])
  assert.match(version(), /^0\.1\.0/)
  let { browser, page } = await start()
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('追加するスタッフの氏名').fill('更新前の人')
  await page.getByRole('button', { name: '追加' }).click()
  await page.getByLabel('更新前の人の氏名').waitFor()

  // 偽の更新は取り込まない
  await page.getByRole('link', { name: 'データ', exact: true }).click()
  await page.getByText('更新の署名を確認できませんでした').waitFor()
  assert.ok(!requests.some((r) => r.url === '/setup.exe'))

  // 正しい更新を取り込み、開き直す
  latest = sign(keys.privateKey)
  await page.getByRole('button', { name: '今すぐ確認' }).click()
  await page.getByText('新しい版の準備ができました（0.1.1）').waitFor({ timeout: 60_000 })
  assert.doesNotMatch(JSON.stringify(requests), /更新前の人|cookie|staging/i)
  await page.getByRole('button', { name: '更新して開き直す' }).click()
  await browser.close().catch(() => {})
  await until('更新', () => existsSync(exe) && version().startsWith('0.1.1') && running(), 120)
  console.log('更新後に自動で開き直した')

  // データが残っている
  await sleep(3000)
  execFileSync('taskkill', ['/F', '/IM', 'medical-shift.exe'])
  await until('終了', () => !running())
  ;({ browser, page } = await start())
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('更新前の人の氏名').waitFor()
  await page.getByRole('link', { name: 'データ', exact: true }).click()
  await page.getByText('今の版: 0.1.1').waitFor()
  await page.getByText('最新です').waitFor()
  await page.getByRole('listitem').filter({ hasText: '更新する前' }).waitFor()

  // インストールした本体が、AIからの接続口としても動く
  await page.getByRole('link', { name: 'AIとの接続' }).click()
  await page.getByLabel('このPCのAIからの接続を許可する').check()
  await page.getByRole('heading', { name: 'Claude Desktop につなぐ' }).waitFor()
  const mcp = new Client({ name: 'e2e', version: '1' }, { versionNegotiation: { mode: 'auto' } })
  await mcp.connect(new StdioClientTransport({ command: exe, args: ['--mcp'], stderr: 'inherit' }))
  assert.match(JSON.stringify(await mcp.callTool({ name: 'get_requests', arguments: { month: '2030-01' } })), /更新前の人/)
  await mcp.close()
  await browser.close().catch(() => {})
  if (running()) execFileSync('taskkill', ['/F', '/IM', 'medical-shift.exe'])
  await until('終了', () => !running())

  // アンインストールしても、データは残る
  await run(path.join(installed, readdirSync(installed).find((f) => /^Uninstall .*\.exe$/.test(f))!), ['/S'])
  await until('アンインストール', () => !existsSync(exe))
  assert.match(readFileSync(path.join(userData, 'data.json'), 'utf8'), /更新前の人/)
  console.log('installer: ok')
} finally {
  server.close()
  if (running()) execFileSync('taskkill', ['/F', '/IM', 'medical-shift.exe'])
}
process.exit(0)
