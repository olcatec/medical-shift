// Electron版: 初期設定から希望の入力までと、再起動後もデータが残ること、自動作成が動くこと
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'
import { addMonths, thisMonth } from '../../src/domain/calendar.ts'
import { openSettings, openStaff } from './menu.ts'

const dir = await mkdtemp(path.join(tmpdir(), 'medical-shift-'))
const launch = async () => {
  const app = await _electron.launch({ args: ['electron/main.js', `--user-data-dir=${dir}`] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  return { app, page }
}
let { app, page } = await launch()
try {
  const click = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const asked = (text: string) => page.getByText(text).waitFor()

  // 初期設定
  assert.equal(await page.getByRole('link', { name: 'メンバーと招待' }).count(), 0)
  await page.getByRole('link', { name: '初期設定を始める' }).click()
  await click('総合病院')
  await asked('担当する部門はどれですか')
  await click('人工心肺')
  await page.getByLabel('ほかの部門の名前').fill('高気圧酸素')
  await click('追加')
  await click('次へ')
  await page.getByLabel('透析 平日の人数').fill('6')
  await page.getByLabel('透析 平日の人数').blur()
  assert.equal(await page.getByLabel('人工心肺 平日の人数').count(), 0)
  await click('次へ')
  await asked('土曜日はどうですか')
  await click('次へ')
  await asked('日曜日はどうですか')
  await click('動く部門はない')
  await asked('祝日はどうですか')
  await click('平日と同じ')
  await asked('当直（泊まり勤務）は毎日何名ですか')
  await click('2名')
  await asked('その日の日中も勤務しますか')

  // 途中で閉じても、続きから再開できる
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('link', { name: '続きから始める' }).click()
  await asked('その日の日中も勤務しますか')
  await click('日勤に続けて当直に入る')
  await asked('最短で何日後ですか')

  // 前の答えを直すと、元の質問へ戻る
  await click(/^「動く部門はない」を変更/)
  await asked('日曜日はどうですか')
  await page.getByLabel('透析 日曜の人数').fill('1')
  await page.getByLabel('透析 日曜の人数').blur()
  await click('次へ')
  await asked('最短で何日後ですか')
  await click('3日後')
  await page.getByLabel('当直者のうち心カテができる人数').fill('1')
  await page.getByLabel('当直者のうち心カテができる人数').blur()
  await click('次へ')
  await asked('オンコール（自宅待機）はありますか')
  await page.getByLabel('心カテ 平日のオンコール').fill('1')
  await page.getByLabel('心カテ 平日のオンコール').blur()
  await page.getByLabel('心カテ 当直者が対応できる夜').selectOption({ label: '当直者に責任者がいれば置かない' })
  await click('次へ')
  await asked('連続勤務は何日まで')
  await click('5日')
  await asked('公休を1人あたり何日まで減らしてよいですか')
  await click('1日まで')
  await page.getByLabel('スタッフの氏名の一覧').fill('技士 一郎\n技士 二郎\n\n技士 三郎\n技士 一郎')
  await click('次へ')
  for (const level of ['担当なし', '1 見習い', '2 単独可']) await click(`技士 一郎 透析: ${level}`)
  await page.getByLabel('技士 一郎 当直に入る').check()
  await page.getByLabel('技士 二郎 同じ部門を続ける').check()
  await page.getByLabel('技士 二郎 オンコールに入る').check()
  await page.getByText(/責任者がまだいない部門: 手術室、心カテ/).waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/setup.png`, fullPage: true })
  await click('設定を終える')
  await asked('設定が終わりました')

  // 相性と、管理者による希望の入力
  await page.getByRole('link', { name: '相性を設定する' }).click()
  await page.getByLabel('1人目').selectOption({ label: '技士 三郎' })
  await page.getByLabel('2人目').selectOption({ label: '技士 一郎' })
  await click('追加')
  await page.getByText('技士 三郎 と 技士 一郎').waitFor()
  await page.getByRole('link', { name: '休暇希望' }).click()
  assert.equal(await page.getByLabel('希望の締切').count(), 0)
  await click('保存')
  await page.getByRole('button', { name: '変更を保存' }).waitFor()
  // 続けてタップした直後に閉じても、最後の変更まで保存される（奇数回なので「休み必須」が残る）
  await app.evaluate(({ ipcMain }) => { // 保存の遅いPCを再現する
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => unknown> })._invokeHandlers
    const save = handlers.get('data:save')!
    handlers.set('data:save', async (...a) => { await new Promise((r) => setTimeout(r, 100)); return save(...a) })
  })
  await page.getByRole('button', { name: '技士 二郎 3日: なし' }).evaluate((b: HTMLElement) => { for (let i = 0; i < 5; i++) b.click() })
  await app.close()

  // 保存されたファイルの中身
  const { data } = JSON.parse(await readFile(path.join(dir, 'data.json'), 'utf8'))
  const settings = data.settings.main
  assert.equal(settings.setupStep, null)
  assert.deepEqual(settings.night, { need: 2, includesDay: true, minGap: 3, skills: [{ sectionId: 'cath', minLevel: 2, count: 1 }] })
  assert.equal(settings.maxOffCut, 1)
  assert.deepEqual(settings.sections.find((k: { id: string }) => k.id === 'cath').onCall,
    { need: { weekday: 1, saturday: 0, sunday: 0, holiday: 0 }, skipLevel: 3 })
  const dialysis = settings.sections.find((k: { id: string }) => k.id === 'dialysis')
  assert.deepEqual(dialysis.demand, {
    weekday: { need: 6 }, saturday: { need: 4 }, sunday: { need: 1 }, holiday: { need: 6 } })
  assert.ok(settings.sections.some((k: { name: string }) => k.name === '高気圧酸素'))
  const id = (name: string) => Object.keys(data.staff).find((k) => data.staff[k].name === name)!
  assert.equal(Object.keys(data.staff).length, 3)
  assert.deepEqual(data.skills[id('技士 一郎')], { levels: { dialysis: 3 }, canNight: true, keepSection: false, canOnCall: false })
  assert.equal(Object.keys(data.affinities).length, 1)
  assert.deepEqual((Object.values(data.requests) as { days: object }[]).map((r) => r.days), [{ 3: 'off' }])

  // 開き直しても残っている
  ;({ app, page } = await launch())
  await page.getByRole('link', { name: '休暇希望', exact: true }).click()
  await page.getByRole('button', { name: '技士 二郎 3日: 休み必須' }).waitFor()

  // 保存を待たずに続けてタップしても、途中の状態に戻らない
  await openStaff(page, '習熟度')
  await page.getByRole('button', { name: '技士 三郎 透析: 担当なし' }).evaluate(async (b: HTMLElement) => {
    for (let i = 0; i < 3; i++) { b.click(); await new Promise((r) => setTimeout(r, 3)) }
  })
  await page.getByRole('button', { name: '技士 三郎 透析: 3 責任者' }).waitFor()
  await page.getByRole('button', { name: '技士 三郎 透析: 3 責任者' }).evaluate((b: HTMLElement) => b.click())
  await page.getByRole('button', { name: '技士 三郎 透析: 担当なし' }).waitFor()
  // 習熟度がまだない人を、名簿で知らせる
  await openStaff(page, '名簿')
  await page.getByRole('link', { name: '習熟度が未入力 2名' }).waitFor()
  // 氏名の変更の直後に別の氏名を変えても、両方残る
  await page.evaluate(() => {
    for (const [from, to] of [['技士 二郎', '技士 次郎'], ['技士 三郎', '技士 三朗']]) {
      const input = document.querySelector<HTMLInputElement>(`[aria-label="${from}の氏名"]`)!
      input.value = to!
      input.dispatchEvent(new Event('change'))
    }
  })
  await page.getByLabel('技士 次郎の氏名').waitFor()
  await page.getByLabel('技士 三朗の氏名').waitFor()
  // 入力の途中で別の保存が終わっても、入力した文字が残る
  await page.getByLabel('技士 次郎の氏名').fill('技士 二郎')
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('[aria-label="技士 三朗の氏名"]')!
    input.value = '技士 三浪'
    input.dispatchEvent(new Event('change'))
  })
  await page.getByLabel('技士 三浪の氏名').waitFor()
  assert.equal(await page.getByLabel('技士 次郎の氏名').inputValue(), '技士 二郎')
  await page.getByLabel('技士 三浪の氏名').fill('技士 三郎')
  await page.getByLabel('技士 三浪の氏名').blur()
  await page.getByLabel('技士 二郎の氏名').waitFor()
  await page.getByLabel('技士 三郎の氏名').waitFor()

  // 自動作成と手直し
  let accepts = true
  const confirms: string[] = []
  page.on('dialog', (d) => { confirms.push(d.message()); return accepts ? d.accept() : d.dismiss() })
  await page.getByRole('link', { name: 'シフト作成' }).click()
  await click('自動作成')
  await page.getByText('作成しました').waitFor({ timeout: 60_000 })
  await page.getByRole('button', { name: /^技士 二郎 3日: 休 希望: 休み必須/ }).waitFor()
  const assign = async () => {
    await click(/^技士 二郎 5日:/)
    await page.getByRole('dialog').getByRole('button', { name: /^透析/ }).click()
    await page.getByRole('dialog').getByText('違反: 5日 技士 二郎さんは透析を担当しない設定です').waitFor()
    await click('決定')
  }
  // 手直しは1つ戻せる
  const fifth = page.getByRole('button', { name: /^技士 二郎 5日:/ }), original = (await fifth.getAttribute('aria-label'))!
  assert.equal(await page.getByRole('button', { name: '1つ戻す' }).count(), 0)
  await assign()
  await page.getByRole('button', { name: /^技士 二郎 5日: 透.* 固定$/ }).waitFor()
  await click('1つ戻す')
  await page.getByText('1つ前に戻しました').waitFor()
  await page.getByRole('button', { name: original, exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '1つ戻す' }).count(), 0)
  await assign()
  // 指摘は種類ごとにまとまり、押すと内訳が開いて表の欄が目立つ
  await click(/^違反:\s*担当しない部門\s*1件$/)
  await page.getByRole('list', { name: '担当しない部門の内訳' }).getByRole('button', { name: '5日 技士 二郎さんは透析を担当しない設定です' }).click()
  await click('作り直す')
  await page.getByText('技士 二郎さんは、固定された部門を担当しない設定です').waitFor()
  await click('ほかの操作')
  await click(/^固定をすべて外す/)
  await click('ほかの操作')
  await page.getByRole('button', { name: /^固定をすべて外す/ }).waitFor({ state: 'detached' })
  await click('ほかの操作')
  await click('作り直す')
  await page.getByText('作成しました').waitFor({ timeout: 60_000 })
  // 責任者を登録していないので、その違反だけが出る
  await page.getByRole('button', { name: /^違反:\s*心カテの責任者が未登録$/ }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^違反:(?!.*責任者)/ }).count(), 0)

  // AIとの接続。許可するまでは使えず、許可すると開いている画面にも反映される
  const connect = async (command: string, args: string[], mode: 'auto' | 'legacy') => {
    const client = new Client({ name: 'e2e', version: '1' }, { versionNegotiation: { mode } })
    await client.connect(new StdioClientTransport({ command, args, stderr: 'ignore' }))
    return { client, call: async (name: string, args = {}) => {
      const r = await client.callTool({ name, arguments: args }, { timeout: 60_000 }) as { isError?: boolean; content: { text: string }[] }
      return `${r.isError ? 'ERROR ' : ''}${r.content[0]!.text}`
    } }
  }
  const month = (await page.evaluate(() => location.hash)).match(/\d{4}-\d{2}/)?.[0] ?? addMonths(thisMonth(), 1)
  const info = await page.evaluate(() => window.desktop!.mcpInfo())
  assert.equal(info.on, false)
  const mcp = await connect(info.command, [...info.args, `--user-data-dir=${dir}`], 'auto')
  assert.equal(mcp.client.getNegotiatedProtocolVersion(), '2026-07-28')
  assert.ok((await mcp.client.listTools()).tools.some((t) => t.name === 'create_draft'))
  assert.match(await mcp.call('get_overview'), /^ERROR シフト作成アプリに接続できません/)
  await openSettings(page, 'AIとの接続')
  await page.getByLabel('このPCのAIからの接続を許可する').check()
  await page.getByRole('heading', { name: 'Claude Desktop につなぐ' }).waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ai-pc.png`, fullPage: true })
  assert.match(await mcp.call('get_overview'), /施設管理者/)
  const jiro = (await mcp.call('list_staff')).match(/- ([^、]+)、技士 二郎/)![1]!
  await page.getByRole('link', { name: '休暇希望' }).click()
  assert.match(await mcp.call('set_requests', { month, staffId: jiro, changes: [{ day: 4, type: 'noNight' }] }), /保存しました/)
  await page.getByRole('button', { name: '技士 二郎 4日: 当直・オンコール免除' }).waitFor()
  assert.match(await mcp.call('create_draft', { month }), /下書きを作りました/)

  // Claude Desktop 用のファイルを取り出し、これまでの仕様のクライアントからもつながる
  const bundle = path.join(dir, 'x.mcpb'), unpacked = path.join(dir, 'unpacked')
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, bundle)
  await openSettings(page, 'AIとの接続')
  await click('接続用のファイルを保存')
  await page.getByText('保存しました').waitFor()
  await mkdir(unpacked)
  execFileSync(path.join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-xf', bundle, '-C', unpacked])
  const manifest = JSON.parse(await readFile(path.join(unpacked, 'manifest.json'), 'utf8'))
  assert.deepEqual([manifest.name, manifest.server.entry_point], ['medical-shift', 'server.js'])
  // このテストのデータの場所を使わせる
  const script = path.join(unpacked, 'server.cjs')
  await writeFile(script, (await readFile(path.join(unpacked, 'server.js'), 'utf8')).replace('"--mcp"', `"--mcp",${JSON.stringify(`--user-data-dir=${dir}`)}`))
  const old = await connect(process.execPath, [script], 'legacy')
  assert.match(await old.call('get_draft', { month }), /下書き/)
  await page.getByLabel('このPCのAIからの接続を許可する').uncheck()
  await page.getByRole('heading', { name: 'Claude Desktop につなぐ' }).waitFor({ state: 'detached' })
  assert.match(await old.call('get_overview'), /^ERROR/)
  await page.getByLabel('このPCのAIからの接続を許可する').check()
  await page.getByRole('heading', { name: 'Claude Desktop につなぐ' }).waitFor()
  await Promise.all([mcp.client.close(), old.client.close()])
  await page.getByRole('link', { name: 'シフト作成' }).click()

  // PDF
  const pdf = path.join(dir, 'out.pdf')
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, pdf)
  await click('ほかの操作')
  await click('PDF')
  let head = ''
  for (let i = 0; i < 150 && !head; i++) { await page.waitForTimeout(100); head = (await readFile(pdf).catch(() => Buffer.alloc(0))).subarray(0, 5).toString() }
  assert.equal(head, '%PDF-')

  // 同梱ソフトウェアのライセンスを読める
  const [licenses] = await Promise.all([app.waitForEvent('window'), page.getByRole('link', { name: 'ライセンス' }).click()])
  await licenses.getByText('HiGHS / highs-js').waitFor()
  await licenses.close()

  // デモ: 架空の30名で自動作成する。自分のデータは変わらない
  const before = await readFile(path.join(dir, 'data.json'), 'utf8')
  await page.goto('app://local/#/demo')
  await page.getByRole('heading', { name: 'デモ病院' }).waitFor()
  await page.getByRole('link', { name: 'シフト作成' }).click()
  await click('自動作成')
  await page.getByText('作成しました').waitFor({ timeout: 90_000 })
  assert.equal(await page.getByText(/^違反:/).count(), 0)
  // 作成中の手直しは受け付けない。中止すると再びできる
  const cell = page.getByRole('button', { name: /^スタッフ30 1日:/ })
  await cell.waitFor()
  await click('作り直す')
  await page.getByText('作成が終わるまで変更できません').waitFor()
  assert.equal(await cell.count(), 0)
  // 作成中に移動しようとすると確認され、断れば作成が続く
  accepts = false
  await page.getByRole('link', { name: '休暇希望' }).click()
  assert.equal(confirms.at(-1), '自動作成を中止して移動しますか？')
  await page.getByText('シフトを作成中…').waitFor()
  await click('中止')
  await cell.waitFor()
  await click('作り直す')
  await page.getByText('シフトを作成中…').waitFor()
  accepts = true
  await page.getByRole('link', { name: '休暇希望' }).click()
  await page.getByRole('heading', { name: '休暇希望' }).waitFor()
  await click('デモを終える')
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('技士 一郎の氏名').waitFor()
  assert.equal(await readFile(path.join(dir, 'data.json'), 'utf8'), before)

  // 書き出し、読み込みで置き換え、自動バックアップから戻す
  const exported = path.join(dir, 'export.json')
  await app.evaluate(({ session }, savePath) => { session.defaultSession.on('will-download', (_, item) => item.setSavePath(savePath)) }, exported)
  await openSettings(page, 'データ')
  await page.getByText('更新を自動で受け取りません').waitFor()
  await click('ファイルに保存')
  let text = ''
  for (let i = 0; i < 50 && !text; i++) { await page.waitForTimeout(100); text = await readFile(exported, 'utf8').catch(() => '') }
  const file = JSON.parse(text)
  assert.deepEqual(file.data, JSON.parse(before).data)
  file.data.staff = { only: { name: '移行した人', order: 1, active: true } }
  await page.getByLabel('読み込むファイル').setInputFiles({ name: 'move.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await page.getByText('スタッフ1名、').waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/data-pc.png`, fullPage: true })
  await click('置き換える')
  await page.getByText('読み込みました').waitFor()
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('移行した人の氏名').waitFor()
  await openSettings(page, 'データ')
  await page.getByRole('listitem').filter({ hasText: '読み込む前' }).getByRole('button', { name: 'この時点に戻す' }).click()
  await page.getByRole('heading', { name: 'シフト作成' }).waitFor()
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('技士 一郎の氏名').waitFor()

  // データファイルが壊れても、バックアップから戻せる。閉じると、AIとの接続に使う情報も消える
  await readFile(path.join(dir, 'mcp.json'))
  await app.close()
  await assert.rejects(readFile(path.join(dir, 'mcp.json')))
  await writeFile(path.join(dir, 'data.json'), '{"format":"medical')
  ;({ app, page } = await launch())
  page.on('dialog', (d) => d.accept())
  await page.getByText('データファイルが壊れています').waitFor()
  await page.getByRole('listitem').filter({ hasText: '復元する前' }).getByRole('button', { name: 'この時点に戻す' }).click()
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByLabel('移行した人の氏名').waitFor()
  console.log('electron: ok')
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
