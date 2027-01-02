// 自分のFirebaseプロジェクトに導入する。使い方: npm run setup（docs/self-hosting.md を参照）
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { inspect, isEmail, isProjectId, ownerLink, registerFacility, renewOwner, waitForAccess, type ProjectState, type Target } from './lib/bootstrap.ts'
import { accessToken, CLI, currentAccount } from './lib/login.ts'
import { readShared, type Shared } from './lib/shared.ts'

const TEMP_CONFIG = 'firebase.setup.json'
const { values: args } = parseArgs({ options: {
  project: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, location: { type: 'string' },
  'owner-link': { type: 'boolean', default: false }, yes: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false },
} })

class Stop extends Error {}
const firebase = (...argv: string[]) => spawnSync(process.execPath, [CLI, ...argv], { stdio: 'inherit' }).status === 0
const run = (...argv: string[]) => { if (!firebase(...argv)) throw new Stop('上のエラーのため中断しました。解決してから、もう一度実行してください。') }

/** アクセストークンとメールアドレスを得る。ログインしていなければ、ログインの画面を開く */
async function authenticate(): Promise<{ token: string; email: string }> {
  if (!currentAccount()) {
    console.log('Firebaseにログインします。ブラウザが開きます。')
    run('login')
  }
  return { token: await accessToken(), email: currentAccount()?.user?.email ?? '' }
}

const input = createInterface({ input: process.stdin, output: process.stdout })
async function ask(label: string, given: string | undefined, initial: string, ok: (v: string) => boolean, hint: string): Promise<string> {
  if (given !== undefined) {
    if (!ok(given)) throw new Stop(`${label}: ${hint}`)
    return given
  }
  for (;;) {
    const v = (await input.question(`${label}${initial ? `（空欄なら ${initial}）` : ''}: `)).trim() || initial
    if (ok(v)) return v
    console.log(`  ${hint}`)
  }
}

const askName = () => ask('病院名', args.name, '', (v) => v.length > 0 && v.length <= 100, '1〜100文字で入力してください')
const askEmail = async (initial: string) => (await ask('最初の管理者のメールアドレス', args.email, initial, isEmail, 'メールアドレスを入力してください')).toLowerCase()
const confirmed = async () => args.yes || /^y(es)?$/i.test(await input.question('実行しますか？ [y/N]: '))

async function relink(target: Target, state: ProjectState, origin: string) {
  if (args.email !== undefined && !isEmail(args.email)) throw new Stop('メールアドレスの形式が正しくありません')
  const owners = state === 'installed' ? await renewOwner(target, args.email?.toLowerCase()) : []
  if (!owners.length) throw new Stop('登録を待っている最初の管理者はいません。')
  for (const o of owners) console.log(`\n${o.email} だけに渡してください。前のリンクは使えなくなりました。\n  ${ownerLink(origin, o)}`)
}

/** 別のアプリも使うプロジェクト。反映は npm run deploy だけで行い、ここでは病院の登録だけをする */
async function addFacility(t: Shared, token: string) {
  if (args.project !== undefined && args.project !== t.project) throw new Stop(`deploy.local.json のプロジェクト（${t.project}）と違います。`)
  const target = { projectId: t.project, database: t.database, token }
  const state = await inspect(target)
  if (state === 'foreign') throw new Stop(`データベース ${t.database} に、別のアプリのデータがあります。`)
  if (args['owner-link']) return relink(target, state, t.origin)
  console.log(`${t.project} のデータベース ${t.database} に、病院を1つ登録します。\n`)
  const name = await askName(), email = await askEmail('')
  console.log(`\n  病院名  ${name}\n  管理者  ${email}\n  公開先  ${t.origin}\n`)
  if (args['dry-run']) return console.log('確認だけを行いました。何も変更していません。')
  if (!await confirmed()) return console.log('中止しました。何も変更していません。')
  const owner = await registerFacility(target, name, email)
  console.log(`\n登録しました。次のリンクを、管理者になる人だけに渡してください。\n  ${ownerLink(t.origin, owner)}`)
}

async function main() {
  const shared = readShared()
  const { token, email: account } = await authenticate()
  console.log(`\nログイン中のアカウント: ${account}`)
  if (shared) return addFacility(shared, token)
  console.log('このアプリ専用のFirebaseプロジェクトが必要です。まだなければ https://console.firebase.google.com/ で作成してください。\n')

  const projectId = await ask('プロジェクトID', args.project, '', isProjectId, '英小文字・数字・ハイフンのIDを入力してください（表示名ではありません）')
  const check = await fetch(`https://firebase.googleapis.com/v1beta1/projects/${projectId}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!check.ok) throw new Stop(`プロジェクト ${projectId} を開けません。IDと、${account} の権限を確認してください。`)

  const target = { projectId, token }
  const state = await inspect(target)
  if (state === 'foreign') throw new Stop('このプロジェクトには、別のアプリのデータがあります。上書きを防ぐため中断しました。専用のプロジェクトを作成してください。')
  if (args['owner-link']) return relink(target, state, `https://${projectId}.web.app`)
  if (state === 'installed') throw new Stop('このプロジェクトには導入済みです。アプリを更新する場合は、npm run deploy を実行してください。管理者用のリンクを作り直す場合は、npm run setup -- --owner-link を実行してください。')
  const site = await fetch(`https://${projectId}.web.app/`).then((r) => (r.ok ? r.text() : ''), () => '')
  if (site && !site.includes('<title>シフト作成</title>') && !site.includes('Firebase Hosting Setup Complete')) {
    throw new Stop(`https://${projectId}.web.app/ には別のサイトがあります。上書きを防ぐため中断しました。専用のプロジェクトを作成してください。`)
  }

  const name = await askName(), email = await askEmail(account)
  const location = await ask('データの保存地域', args.location, 'asia-northeast1', (v) => /^[a-z]+[a-z0-9-]*$/.test(v), '例: asia-northeast1（東京）、asia-northeast2（大阪）')

  console.log(`\n次の内容で導入します。
  プロジェクト  ${projectId}
  病院名        ${name}
  管理者        ${email}
  保存地域      ${location}（後から変更できません）
  ログイン方法  メールアドレスとGoogle（問い合わせ先として ${account} が表示されます）
  公開先        https://${projectId}.web.app\n`)
  if (args['dry-run']) return console.log('確認だけを行いました。何も変更していません。')
  if (!await confirmed()) return console.log('中止しました。何も変更していません。')

  if (!await waitForAccess(target, () => console.log('プロジェクトの権限が反映されるのを待っています。作成した直後は数分かかります。'))) {
    throw new Stop(`5分待ちましたが、プロジェクト ${projectId} を操作できません。作成した直後なら、しばらくしてからもう一度実行してください。続く場合は、${account} がプロジェクトの「オーナー」か確認してください。`)
  }

  const vite = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], { stdio: 'inherit' })
  if (vite.status !== 0) throw new Stop('アプリのビルドに失敗しました。')

  const config = JSON.parse(readFileSync('firebase.json', 'utf8'))
  config.firestore.location = location
  config.auth = { providers: { emailPassword: true, googleSignIn: { oAuthBrandDisplayName: 'シフト作成', supportEmail: account } } }
  writeFileSync(TEMP_CONFIG, JSON.stringify(config, null, 2))
  try {
    run('deploy', '--only', 'auth,firestore,hosting', '--project', projectId, '--config', TEMP_CONFIG)
  } finally {
    rmSync(TEMP_CONFIG, { force: true })
  }
  // データベースの作成やビルドに時間がかかるため、トークンを取り直す
  const owner = await registerFacility({ projectId, token: (await authenticate()).token }, name, email)
  if (!existsSync('.firebaserc')) writeFileSync('.firebaserc', `${JSON.stringify({ projects: { default: projectId } }, null, 2)}\n`)

  console.log(`\n導入が終わりました。
  1. 次の管理者用のリンクを開き、${email} でログインします。このリンクは、管理者になる人だけに渡してください
     ${ownerLink(`https://${projectId}.web.app`, owner)}
  2. 「管理者として始める」を押し、質問に答えて初期設定をします
  3. 「メンバーと招待」で招待リンクを作り、スタッフに送ります`)
}

try {
  await main()
} catch (e) {
  console.error(`\n${e instanceof Stop ? e.message : e instanceof Error ? e.stack : e}`)
  process.exitCode = 1
} finally {
  input.close()
}
