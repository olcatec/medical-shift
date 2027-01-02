// 別のアプリも使っているFirebaseプロジェクトに、相手のものを変えずに反映する（docs/shared-project.md）
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { inspect, isProjectId } from './bootstrap.ts'

export const SHARED_FILE = 'deploy.local.json'
export const CODEBASE = 'medical-shift'

export interface Shared {
  project: string
  /** このアプリ専用のデータベースとサイト。どちらも先に作っておく */
  database: string
  site: string
  /** 公開先。例: https://shift.example.jp */
  origin: string
}

/** 共有のプロジェクトへ反映する設定。なければ null（専用のプロジェクト） */
export function readShared(): Shared | null {
  return existsSync(SHARED_FILE) ? parseShared(JSON.parse(readFileSync(SHARED_FILE, 'utf8'))) : null
}
export function parseShared(v: any): Shared {
  const bad = (name: string, why: string) => { throw new Error(`${SHARED_FILE} の ${name} が正しくありません（${why}）`) }
  if (!isProjectId(v.project ?? '')) bad('project', 'プロジェクトID')
  // (default) は相手のアプリのもの
  if (!/^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(v.database ?? '') || v.database === 'default') bad('database', 'このアプリ専用のデータベース。既定のものは使えません')
  // プロジェクトIDと同じ名前のサイトは、相手のアプリが使う既定のサイト
  if (!/^[a-z0-9][a-z0-9-]{2,}[a-z0-9]$/.test(v.site ?? '') || v.site === v.project) bad('site', 'このアプリ専用のサイト。既定のものは使えません')
  if (!URL.canParse(v.origin ?? '') || new URL(v.origin).origin !== v.origin || !v.origin.startsWith('https://')) bad('origin', '例: https://shift.example.jp')
  return { project: v.project, database: v.database, site: v.site, origin: v.origin }
}

/** 共有のプロジェクトでの関数の名前。相手の関数と重ならないようにする */
export const sharedName = (name: string) => `shift${name[0]!.toUpperCase()}${name.slice(1)}`

/**
 * このサイトのログインは、相手のアプリのログインと同じ人のもの。画面に紛れ込んだスクリプトが動いたり、外へ送ったりできないようにする。
 * google.com と gstatic.com は、App Check の reCAPTCHA Enterprise が使う
 */
const RECAPTCHA = 'https://www.google.com/recaptcha/'
export const CSP = [
  "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval' ${RECAPTCHA} https://www.gstatic.com/recaptcha/`,
  `connect-src 'self' https://*.googleapis.com ${RECAPTCHA}`, `frame-src ${RECAPTCHA} https://recaptcha.google.com/recaptcha/`,
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ')

/** 反映の設定を、専用のデータベースとサイトだけに絞る。元の設定の確認（predeploy）は checkShared が代わる */
export function sharedConfig(config: any, t: Shared) {
  const { predeploy: _f, location: _l, ...firestore } = config.firestore
  const { predeploy: _h, ...hosting } = config.hosting
  return { ...config, firestore: [{ ...firestore, database: t.database }], hosting: [{ ...hosting, site: t.site,
    headers: [...hosting.headers, { source: '**', headers: [{ key: 'Content-Security-Policy', value: CSP }] }] }] }
}
export const sharedOnly = (t: Shared, names: string[]) =>
  [...names.map((n) => `functions:${CODEBASE}:${n}`), `firestore:${t.database}`, `hosting:${t.site}`].join()

export interface Fn { id: string; codebase?: string }
/** 名前が同じ関数は、別のアプリのものでも上書きされる。大文字と小文字だけの違いも、動く場所の名前が重なる */
export const clashes = (names: string[], live: Fn[]) =>
  live.filter((f) => f.codebase !== CODEBASE && names.some((n) => n.toLowerCase() === f.id.toLowerCase())).map((f) => f.id)

export interface Release { version?: { name?: string }; message?: string }
export const releaseMessage = (commit: string) => `${CODEBASE} ${commit}`
/** 公開中の版のコミット。まだ公開していなければ null。このアプリのものと確かめられなければ失敗する */
export function liveCommit(releases: Release[]): string | null {
  if (!releases.length) return null
  // コンソールで前の版に戻した公開には、コメントが付かない。同じ版を最初に公開したときのものを見る
  const same = releases.filter((r) => r === releases[0] || (r.version?.name && r.version.name === releases[0]!.version?.name))
  for (const r of same) {
    const commit = r.message?.match(new RegExp(`^${CODEBASE} ([0-9a-f]{40})$`))?.[1]
    if (commit) return commit
  }
  throw new Error('公開中の版が、このアプリのものと確かめられません。サイトの名前を確認してください')
}

const git = (...args: string[]) => spawnSync('git', args, { encoding: 'utf8' })
const out = (...args: string[]) => {
  const r = git(...args)
  if (r.status !== 0) throw new Error(`git ${args[0]} に失敗しました: ${r.stderr.trim()}`)
  return r.stdout.trim()
}
/** 統合済みの最新の版だけを反映する。作業中のブランチや、古い版では上書きしない */
export function checkCommit(): string {
  if (out('status', '--porcelain')) throw new Error('まだコミットしていない変更があります。共有のプロジェクトには、統合済みの版だけを反映します')
  out('fetch', '--quiet', 'origin', 'main')
  const head = out('rev-parse', 'HEAD')
  if (head !== out('rev-parse', 'FETCH_HEAD')) throw new Error('いまの版は、origin/main の最新と違います。main を取り込んでから、もう一度実行してください')
  return head
}

async function get(t: Shared, token: string, url: string): Promise<any> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': t.project } })
  if (!res.ok) throw new Error(`本番の状態を確認できません（${res.status}）: ${new URL(url).pathname}`)
  return res.json()
}
async function list(t: Shared, token: string, url: string, key: string): Promise<any[]> {
  const all: any[] = []
  for (let page = ''; ;) {
    const body = await get(t, token, `${url}?pageSize=100${page && `&pageToken=${encodeURIComponent(page)}`}`)
    // 一部の地域を読めないまま、重なりがないと判断しない
    if (body.unreachable?.length) throw new Error('本番の一部の地域を確認できません。時間をおいて、もう一度実行してください')
    all.push(...(body[key] ?? []))
    page = body.nextPageToken ?? ''
    if (!page) return all
  }
}
const last = (name: string) => name.split('/').pop()!
const HOSTING = 'https://firebasehosting.googleapis.com/v1beta1'

const functionsOf = async (t: Shared, token: string) =>
  (await list(t, token, `https://cloudfunctions.googleapis.com/v2/projects/${t.project}/locations/-/functions`, 'functions')).map((f) => ({
    id: last(f.name), codebase: f.labels?.['firebase-functions-codebase'] as string | undefined, updated: String(f.updateTime) }))

/** このアプリ以外のものの、いまの版。反映の前後で比べる */
export async function othersOf(t: Shared, token: string): Promise<Record<string, string>> {
  const [functions, sites, rules] = await Promise.all([
    functionsOf(t, token),
    list(t, token, `${HOSTING}/projects/${t.project}/sites`, 'sites'),
    list(t, token, `https://firebaserules.googleapis.com/v1/projects/${t.project}/releases`, 'releases'),
  ])
  const hosting = await Promise.all(sites.map((s) => last(s.name)).filter((s) => s !== t.site).map(async (s) =>
    [`サイト ${s}`, String((await get(t, token, `${HOSTING}/sites/${s}/releases?pageSize=1`)).releases?.[0]?.name)]))
  return Object.fromEntries([
    ...functions.filter((f) => f.codebase !== CODEBASE).map((f) => [`関数 ${f.id}`, f.updated]),
    ...hosting,
    ...rules.filter((r) => !r.name.endsWith(`/releases/cloud.firestore/${t.database}`)).map((r) => [`ルール ${r.name.split('/releases/')[1]}`, `${r.rulesetName} ${r.updateTime}`]),
  ])
}
export const changedOthers = (before: Record<string, string>, after: Record<string, string>) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k])

/** 反映してよいかを、本番を読むだけで確かめる */
export async function checkShared(t: Shared, token: string, names: string[], head: string): Promise<{ live: string | null }> {
  const databases = (await get(t, token, `https://firestore.googleapis.com/v1/projects/${t.project}/databases`)).databases ?? []
  // ないまま反映すると、地域などを選べないまま作られてしまう
  if (!databases.some((d: any) => last(d.name) === t.database)) throw new Error(`データベース ${t.database} がありません。先に作ってください`)
  if (await inspect({ projectId: t.project, database: t.database, token }) === 'foreign') throw new Error(`データベース ${t.database} に、別のアプリのデータがあります`)
  const same = clashes(names, await functionsOf(t, token))
  if (same.length) throw new Error(`同じ名前の関数を、別のアプリが使っています: ${same.join('、')}`)
  const live = liveCommit((await get(t, token, `${HOSTING}/sites/${t.site}/releases?pageSize=100`)).releases ?? [])
  if (live && git('merge-base', '--is-ancestor', live, head).status !== 0) throw new Error(`公開中の版（${live.slice(0, 7)}）が、いまの版に含まれていません。古い版で上書きしないよう中断しました`)
  return { live }
}
