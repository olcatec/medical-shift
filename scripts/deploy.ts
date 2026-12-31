// アプリを反映する。使い方: npm run deploy（引数はそのまま firebase deploy に渡す）
// config.local.json に "mcp"、"notify"、"calendar" があれば、必要な Cloud Functions も反映する（docs/ai.md、docs/notify.md、docs/calendar.md）
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const CODEBASE = 'medical-shift'
/** 設定で有効になっている関数 */
export function functionsOf(local: any): string[] {
  const { notify } = local
  if (notify && !/^[A-Za-z0-9_-]{87}$/.test(notify.vapidKey ?? '')) throw new Error('config.local.json の notify.vapidKey が正しくありません（docs/notify.md）')
  if (notify && !/^1:\d+:web:[0-9a-z]+$/.test(notify.appId ?? '')) throw new Error('config.local.json の notify.appId が正しくありません（docs/notify.md）')
  return [...(local.mcp === true ? ['mcp'] : []), ...(notify ? ['notify', 'notifyDeadline'] : []), ...(local.calendar === true ? ['calendar'] : [])]
}

/** 使う関数を反映の対象に加え、AIの接続口とカレンダーのURLを、画面と同じ公開先に割り当てる */
export function withFunctions(config: any, names: string[]) {
  const SOURCES: Record<string, string[]> = {
    mcp: ['/mcp', '/oauth/**', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/**', '/.well-known/oauth-authorization-server'],
    calendar: ['/calendar/**'],
  }
  const rewrites = names.flatMap((functionId) => (SOURCES[functionId] ?? []).map((source) => ({ source, function: { functionId, region: 'asia-northeast1' } })))
  return {
    ...config,
    functions: [{ source: 'functions', codebase: CODEBASE, ignore: ['node_modules', '.git', '*.log'] }],
    hosting: { ...config.hosting, rewrites: [...rewrites, ...config.hosting.rewrites] },
  }
}
export const onlyOf = (names: string[]) => [...names.map((n) => `functions:${CODEBASE}:${n}`), 'firestore', 'hosting'].join()

if (import.meta.main) {
  const TEMP = 'firebase.deploy.json'
  const node = (...args: string[]) => { if (spawnSync(process.execPath, args, { stdio: 'inherit' }).status !== 0) throw new Error('上のエラーのため中断しました') }
  const vite = (...args: string[]) => node('node_modules/vite/bin/vite.js', 'build', ...args)
  const firebase = (...args: string[]) => node(createRequire(import.meta.url).resolve('firebase-tools/lib/bin/firebase.js'), 'deploy', ...args, ...process.argv.slice(2))
  try {
    const names = functionsOf(existsSync('config.local.json') ? JSON.parse(readFileSync('config.local.json', 'utf8')) : {})
    vite()
    if (names.length) {
      vite('--config', 'vite.functions.config.ts')
      writeFileSync(TEMP, JSON.stringify(withFunctions(JSON.parse(readFileSync('firebase.json', 'utf8')), names), null, 2))
      firebase('--config', TEMP, '--only', onlyOf(names))
    } else firebase('--only', onlyOf([]))
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
  } finally {
    rmSync(TEMP, { force: true })
  }
}
