// アプリを反映する。使い方: npm run deploy（引数はそのまま firebase deploy に渡す）
// config.local.json に "mcp": true があれば、AIとの接続口（Cloud Functions）も反映する（docs/ai.md）
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

/** 接続口のURLを、画面と同じ公開先に割り当てる */
export function withMcp(config: any) {
  const to = { functionId: 'mcp', region: 'asia-northeast1' }
  return {
    ...config,
    functions: [{ source: 'functions', codebase: 'mcp', ignore: ['node_modules', '.git', '*.log'] }],
    hosting: { ...config.hosting, rewrites: [
      ...['/mcp', '/oauth/**', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/**', '/.well-known/oauth-authorization-server']
        .map((source) => ({ source, function: to })), ...config.hosting.rewrites] },
  }
}

if (import.meta.main) {
  const TEMP = 'firebase.deploy.json'
  const node = (...args: string[]) => { if (spawnSync(process.execPath, args, { stdio: 'inherit' }).status !== 0) throw new Error('上のエラーのため中断しました') }
  const vite = (...args: string[]) => node('node_modules/vite/bin/vite.js', 'build', ...args)
  const firebase = (...args: string[]) => node(createRequire(import.meta.url).resolve('firebase-tools/lib/bin/firebase.js'), 'deploy', ...args, ...process.argv.slice(2))
  const mcp = existsSync('config.local.json') && JSON.parse(readFileSync('config.local.json', 'utf8')).mcp === true
  try {
    vite()
    if (mcp) {
      vite('--config', 'vite.functions.config.ts')
      writeFileSync(TEMP, JSON.stringify(withMcp(JSON.parse(readFileSync('firebase.json', 'utf8'))), null, 2))
      firebase('--config', TEMP, '--only', 'functions:mcp,firestore,hosting')
    } else firebase('--only', 'firestore,hosting')
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
  } finally {
    rmSync(TEMP, { force: true })
  }
}
