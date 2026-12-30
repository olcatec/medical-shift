// @ts-check
// 遠隔更新。配信サーバーが侵害されても不正な更新が入らないよう、ビルド時に埋め込んだ公開鍵で署名を確かめる
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const MAX_SIZE = 500_000_000

/** @typedef {{ version: string, url: string, sha512: string, size: number, notes: string }} Release */
/** @typedef {{ status: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error', version?: string, notes?: string, message?: string }} State */

/** 手元での試験だけは、暗号化なしの通信を認める @param {string} url */
export const isSafeUrl = (url) => /^https:\/\//.test(url) || /^http:\/\/127\.0\.0\.1(:\d+)?\//.test(url)

/** @param {string} a @param {string} b */
export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) {
    const d = (x?.[i] ?? 0) - (y?.[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return false
}

/**
 * 署名を確かめてから、中身を読む
 * @param {string} text @param {string} publicKey SPKI（DER）のBase64
 * @returns {Release}
 */
export function readManifest(text, publicKey) {
  const { payload, signature } = JSON.parse(text)
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'ed25519' || typeof payload !== 'string' || typeof signature !== 'string'
    || !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))) {
    throw new Error('更新の署名を確認できませんでした')
  }
  const r = JSON.parse(payload)
  if (r.app !== 'medical-shift' || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(r.version) || !isSafeUrl(String(r.url))
    || !/^[0-9a-f]{128}$/.test(r.sha512) || !Number.isInteger(r.size) || r.size <= 0 || r.size > MAX_SIZE) {
    throw new Error('更新の情報が正しくありません')
  }
  return { version: r.version, url: r.url, sha512: r.sha512, size: r.size, notes: String(r.notes ?? '').slice(0, 2000) }
}

/** @param {string} file */
async function sha512(file) {
  const hash = createHash('sha512')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

/**
 * @param {{ url?: string, publicKey?: string, current: string, dir: string,
 *   fetch: (url: string, init?: RequestInit) => Promise<Response>, onState?: (s: State) => void }} o
 */
export function createUpdater({ url, publicKey, current, dir, fetch, onState = () => {} }) {
  const enabled = !!url && !!publicKey && isSafeUrl(url)
  /** @type {State} */
  let state = { status: enabled ? 'idle' : 'off' }
  /** @type {{ release: Release, file: string } | null} */
  let ready = null
  /** @type {Promise<void> | null} */
  let running = null
  const set = (/** @type {State} */ s) => { state = s; onState(s) }

  /** @param {Release} r */
  async function download(r) {
    const file = path.join(dir, `medical-shift-setup-${r.version}.exe`)
    await mkdir(dir, { recursive: true })
    // 以前に取り込んだ別の版や、途中で止まったものを消す
    for (const name of await readdir(dir)) if (name !== path.basename(file)) await rm(path.join(dir, name), { force: true, recursive: true })
    if (await stat(file).then(() => true, () => false)) {
      if (await sha512(file) === r.sha512) return file
      await rm(file)
    }
    const res = await fetch(r.url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(60 * 60_000) })
    if (!res.ok || !res.body) throw new Error(`更新を取得できませんでした（${res.status}）`)
    const part = `${file}.part`
    let size = 0
    const limit = async function* (/** @type {AsyncIterable<Uint8Array>} */ source) {
      for await (const chunk of source) {
        size += chunk.length
        if (size > r.size) throw new Error('更新の大きさが、署名された情報と違います')
        yield chunk
      }
    }
    await pipeline(Readable.fromWeb(/** @type {any} */ (res.body)), limit, createWriteStream(part))
    if (await sha512(part) !== r.sha512) {
      await rm(part, { force: true })
      throw new Error('更新の内容が、署名された情報と違います')
    }
    await rename(part, file)
    return file
  }

  async function run() {
    ready = null
    set({ status: 'checking' })
    try {
      // 利用者や施設の情報は送らない
      const res = await fetch(/** @type {string} */ (url), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`更新を確認できませんでした（${res.status}）`)
      const release = readManifest(await res.text(), /** @type {string} */ (publicKey))
      if (!isNewer(release.version, current)) return set({ status: 'latest' })
      set({ status: 'downloading', version: release.version, notes: release.notes })
      const file = await download(release)
      ready = { release, file }
      set({ status: 'ready', version: release.version, notes: release.notes })
    } catch (e) {
      set({ status: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  return {
    state: () => state,
    /** 確認し、新しい版があれば取り込む。実行中なら、その終わりを待つ */
    async check() {
      if (!enabled) return
      if (!ready) running ??= run().finally(() => { running = null })
      await running
    },
    /** 取り込んだインストーラーを、直前にもう一度確かめて返す */
    async installer() {
      if (!ready) throw new Error('更新の準備ができていません')
      if (await sha512(ready.file).catch(() => '') !== ready.release.sha512) {
        ready = null
        set({ status: 'idle' })
        throw new Error('更新のファイルが変わっています。もう一度確認してください')
      }
      return ready.file
    },
  }
}
