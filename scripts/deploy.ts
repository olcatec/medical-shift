// アプリを反映する。使い方: npm run deploy（引数はそのまま firebase deploy に渡す）
// deploy.local.json があれば、別のアプリも使うプロジェクトへ、相手のものを変えずに反映する（docs/shared-project.md）
// config.local.json に "mcp"、"notify"、"calendar" があれば、必要な Cloud Functions も反映する（docs/ai.md、docs/notify.md、docs/calendar.md）
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { accessToken, CLI } from './lib/login.ts'
import { changedOthers, checkCommit, checkShared, CODEBASE, othersOf, readShared, releaseMessage, sharedConfig, sharedName, sharedOnly, type Shared } from './lib/shared.ts'

/** 設定で有効になっている関数 */
export function functionsOf(local: any): string[] {
  const { notify } = local
  if (notify && !/^[A-Za-z0-9_-]{87}$/.test(notify.vapidKey ?? '')) throw new Error('config.local.json の notify.vapidKey が正しくありません（docs/notify.md）')
  if (notify && !/^1:\d+:web:[0-9a-z]+$/.test(notify.appId ?? '')) throw new Error('config.local.json の notify.appId が正しくありません（docs/notify.md）')
  return [...(local.mcp === true ? ['mcp'] : []), ...(notify ? ['notify', 'notifyDeadline'] : []), ...(local.calendar === true ? ['calendar'] : [])]
}

/** 使う関数を反映の対象に加え、AIの接続口とカレンダーのURLを、画面と同じ公開先に割り当てる */
export function withFunctions(config: any, names: string[], nameOf = (name: string) => name) {
  const SOURCES: Record<string, string[]> = {
    mcp: ['/mcp', '/oauth/**', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/**', '/.well-known/oauth-authorization-server'],
    calendar: ['/calendar/**'],
  }
  const rewrites = names.flatMap((functionId) => (SOURCES[functionId] ?? []).map((source) => ({ source, function: { functionId: nameOf(functionId), region: 'asia-northeast1' } })))
  return {
    ...config,
    functions: [{ source: 'functions', codebase: CODEBASE, ignore: ['node_modules', '.git', '*.log'] }],
    hosting: { ...config.hosting, rewrites: [...rewrites, ...config.hosting.rewrites] },
  }
}
export const onlyOf = (names: string[]) => [...names.map((n) => `functions:${CODEBASE}:${n}`), 'firestore', 'hosting'].join()

/** 共有のプロジェクトで使う設定か確かめ、反映する関数を返す */
export function sharedFunctions(local: any, t: Shared): string[] {
  if (local.database !== t.database) throw new Error(`config.local.json の database を "${t.database}" にしてください`)
  if (local.mcp) throw new Error('AIとの接続は、共有のプロジェクトではまだ使えません。config.local.json の mcp を消してください')
  const { handoff: h, appCheck: a, notify } = local
  if (h && !(URL.canParse(h.url ?? '') && h.url.startsWith('https://') && h.label && /^[a-z]+$/.test(h.mark ?? ''))) throw new Error('config.local.json の handoff が正しくありません（docs/shared-project.md）')
  if (a && !(/^[A-Za-z0-9_-]{20,}$/.test(a.siteKey ?? '') && /^1:\d+:web:[0-9a-z]+$/.test(a.appId ?? ''))) throw new Error('config.local.json の appCheck が正しくありません（docs/shared-project.md）')
  if (a && notify && a.appId !== notify.appId) throw new Error('config.local.json の appCheck.appId と notify.appId を同じにしてください')
  return functionsOf(local)
}

if (import.meta.main) {
  const TEMP = 'firebase.deploy.json'
  const node = (args: string[], env = {}) => {
    if (spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, ...env } }).status !== 0) throw new Error('上のエラーのため中断しました')
  }
  const vite = (args: string[] = [], env = {}) => node(['node_modules/vite/bin/vite.js', 'build', ...args], env)
  const firebase = (...args: string[]) => node([CLI, 'deploy', ...args])
  const functions = (env = {}) => vite(['--config', 'vite.functions.config.ts'], env)
  const argv = process.argv.slice(2)
  const local = existsSync('config.local.json') ? JSON.parse(readFileSync('config.local.json', 'utf8')) : {}
  const config = JSON.parse(readFileSync('firebase.json', 'utf8'))

  async function toOwn() {
    const names = functionsOf(local)
    vite()
    if (!names.length) return firebase('--only', onlyOf([]), ...argv)
    functions()
    writeFileSync(TEMP, JSON.stringify(withFunctions(config, names), null, 2))
    firebase('--config', TEMP, '--only', onlyOf(names), ...argv)
  }

  async function toShared(t: Shared) {
    // --only や --force で、反映の範囲を広げさせない
    const extra = argv.filter((a) => !['--yes', '--check'].includes(a))
    if (extra.length) throw new Error(`共有のプロジェクトでは、${extra.join(' ')} を指定できません。使えるのは --check（確認だけ）と --yes だけです`)
    const names = sharedFunctions(local, t), deployed = names.map(sharedName)
    const head = checkCommit()
    const { live } = await checkShared(t, await accessToken(), deployed, head)
    console.log(`
次の内容で反映します。
  プロジェクト    ${t.project}（別のアプリも使っています）
  データベース    ${t.database}（権限ルールと索引）
  サイト          ${t.site}（${t.origin}）
  関数            ${deployed.join('、') || 'なし'}
  版              ${live?.slice(0, 7) ?? '（初めて）'} → ${head.slice(0, 7)}
`)
    if (argv.includes('--check')) return console.log('確認だけを行いました。何も変更していません。')
    if (!argv.includes('--yes')) {
      const input = createInterface({ input: process.stdin, output: process.stdout })
      const answer = await input.question('反映しますか？ [y/N]: ')
      input.close()
      if (!/^y(es)?$/i.test(answer)) return console.log('中止しました。何も変更していません。')
    }
    vite()
    if (names.length) functions({ APP_DATABASE: t.database, APP_ORIGIN: t.origin })
    const shared = sharedConfig(config, t)
    // hosting は1つだけなので、関数を割り当ててから配列に戻す
    const full = names.length ? withFunctions({ ...shared, hosting: shared.hosting[0] }, names, sharedName) : shared
    writeFileSync(TEMP, JSON.stringify({ ...full, hosting: [full.hosting].flat() }, null, 2))
    // ビルドの間に、ほかの人が反映しているかもしれないので、直前にもう一度確かめる
    const token = await accessToken()
    await checkShared(t, token, deployed, head)
    const before = await othersOf(t, token)
    try {
      firebase('--config', TEMP, '--project', t.project, '--only', sharedOnly(t, deployed), '--message', releaseMessage(head), '--non-interactive')
    } finally {
      const changed = changedOthers(before, await othersOf(t, await accessToken()))
      if (changed.length) {
        console.error(`\n反映の間に、別のアプリのものが変わりました。同じ時間に反映した人がいないか、すぐ確認してください:\n  ${changed.join('\n  ')}`)
        process.exitCode = 1
      } else console.log('\n別のアプリの関数、サイト、権限ルールは変わっていません。')
    }
  }

  try {
    const shared = readShared()
    await (shared ? toShared(shared) : toOwn())
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
  } finally {
    rmSync(TEMP, { force: true })
  }
}
