// @ts-check
// データファイルとバックアップ。画面からは名前だけを受け取り、任意の場所を読み書きできないようにする
import { copyFile, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

/** 種類ごとに残す数 */
const KEEP = { daily: 30, restore: 5, import: 5, update: 5, broken: 5 }
const NAME = /^(daily|restore|import|update|broken)-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.json$/

/** @typedef {keyof typeof KEEP} Kind */

/** @param {Date} d */
const stamp = (d) => {
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}
const isMissing = (/** @type {unknown} */ e) => /** @type {{ code?: string }} */ (e)?.code === 'ENOENT'

/**
 * @param {string} dir
 * @param {() => Date} now
 */
export function openStorage(dir, now = () => new Date()) {
  const file = path.join(dir, 'data.json')
  const backups = path.join(dir, 'backups')
  /** 読み書きが重ならないよう、順番に行う @type {Promise<unknown>} */
  let queue = Promise.resolve()
  /** @template T @param {() => Promise<T>} f @returns {Promise<T>} */
  const serial = (f) => {
    const job = queue.then(f)
    queue = job.catch(() => {})
    return job
  }

  const read = async () => {
    try {
      return await readFile(file, 'utf8')
    } catch (e) {
      if (isMissing(e)) return null
      throw e
    }
  }
  /** 途中で電源が切れても壊れないよう、別ファイルに書き終えてから置き換える @param {string} text */
  const write = async (text) => {
    const temp = `${file}.tmp`
    const handle = await open(temp, 'w')
    try {
      await handle.writeFile(text, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temp, file)
  }

  /** 新しい順 */
  const list = async () => {
    const names = await readdir(backups).catch((e) => { if (isMissing(e)) return []; throw e })
    return names.flatMap((name) => {
      const m = NAME.exec(name)
      if (!m) return []
      const [, kind, ...t] = m
      const [y, mo, d, h, mi, s] = t.map(Number)
      return [{ name, kind: /** @type {Kind} */ (kind), time: new Date(y ?? 0, (mo ?? 1) - 1, d, h, mi, s).getTime() }]
    }).sort((a, b) => b.time - a.time || b.name.localeCompare(a.name))
  }
  /** @param {Kind} kind */
  const backup = async (kind) => {
    const text = await read()
    if (text === null) return
    if (kind !== 'broken') {
      // 壊れたファイルで、正常なバックアップを押し出さない
      try { JSON.parse(text) } catch { return }
    }
    await mkdir(backups, { recursive: true })
    await copyFile(file, path.join(backups, `${kind}-${stamp(now())}.json`))
    const old = (await list()).filter((b) => b.kind === kind).slice(KEEP[kind])
    await Promise.all(old.map((b) => rm(path.join(backups, b.name), { force: true })))
  }
  let checked = ''
  /** その日の最初の読み書きで、それまでの内容を残す */
  const daily = async () => {
    const today = stamp(now()).slice(0, 8)
    if (checked === today) return
    try {
      if (!(await list()).some((b) => b.name.startsWith(`daily-${today}-`))) await backup('daily')
      checked = today
    } catch (e) {
      // バックアップの失敗で、作業中の内容の保存まで止めない
      console.error('バックアップに失敗しました', e)
    }
  }

  return {
    load: () => serial(async () => { await daily(); return read() }),
    /** @param {string} text */
    save: (text) => serial(async () => { await daily(); await write(text) }),
    /** @param {Kind} kind */
    backup: (kind) => serial(() => backup(kind)),
    list: () => serial(list),
    /** @param {string} name */
    restore: (name) => serial(async () => {
      if (!(await list()).some((b) => b.name === name)) throw new Error('バックアップが見つかりません')
      const text = await readFile(path.join(backups, name), 'utf8')
      const now = await read()
      if (now !== null) {
        let kind = /** @type {Kind} */ ('restore')
        try { JSON.parse(now) } catch { kind = 'broken' }
        await backup(kind)
      }
      await write(text)
    }),
    /** 進行中の保存が終わるのを待つ */
    idle: () => serial(async () => {}),
  }
}
