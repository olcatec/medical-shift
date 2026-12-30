import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openStorage } from '../electron/storage.js'
import { createUpdater, isNewer, isSafeUrl, readManifest } from '../electron/updater.js'
import { keygen, manifest } from '../scripts/release.ts'

let dir: string
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'medical-shift-')) })
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('データファイルとバックアップ', () => {
  const clock = { now: new Date(2027, 0, 1, 9) }
  const store = () => openStorage(dir, () => clock.now)
  const day = (n: number, h = 9) => { clock.now = new Date(2027, 0, n, h) }
  const names = () => readdir(path.join(dir, 'backups')).catch(() => [])

  it('1日1回、その日の最初に前の内容を残し、30日分だけ持つ', async () => {
    day(1)
    const s = store()
    expect(await s.load()).toBeNull()
    await s.save('{"n":1}')
    expect(await names()).toEqual([])
    day(2); await s.save('{"n":2}'); await s.save('{"n":3}')
    expect(await names()).toEqual(['daily-20270102-090000.json'])
    expect(await readFile(path.join(dir, 'backups', 'daily-20270102-090000.json'), 'utf8')).toBe('{"n":1}')
    for (let d = 3; d <= 35; d++) { day(d); await s.save(`{"n":${d}}`) }
    const list = await s.list()
    expect(list).toHaveLength(30)
    expect(list[0]!.time).toBe(new Date(2027, 0, 35, 9).getTime())
  })
  it('戻すと、戻す前の内容も残る', async () => {
    day(1); const s = store()
    await s.save('{"n":1}')
    day(2); await s.save('{"n":2}')
    await s.restore('daily-20270102-090000.json')
    expect(await s.load()).toBe('{"n":1}')
    expect((await s.list()).map((b) => b.kind).sort()).toEqual(['daily', 'restore'])
  })
  it('壊れたファイルは毎日のバックアップにせず、戻すときは別に残す', async () => {
    day(1); await store().save('{"n":1}')
    day(2); await store().load()
    await writeFile(path.join(dir, 'data.json'), '{"n":')
    day(3)
    const s = store()
    expect(await s.load()).toBe('{"n":')
    expect(await names()).toEqual(['daily-20270102-090000.json'])
    await s.restore('daily-20270102-090000.json')
    expect(await s.load()).toBe('{"n":1}')
    expect(await names()).toContain('broken-20270103-090000.json')
  })
  it('バックアップ以外の場所は読まない', async () => {
    const s = store()
    await s.save('{"n":1}')
    for (const name of ['../data.json', '..\\data.json', 'data.json', '']) await expect(s.restore(name)).rejects.toThrow('見つかりません')
  })
})

describe('遠隔更新', () => {
  const keys = keygen()
  const installer = Buffer.from('installer '.repeat(1000))
  const url = 'https://update.test/latest.json', file = 'https://update.test/setup.exe'
  const signed = (version = '0.2.0', privateKey = keys.privateKey) => manifest({ version, url: file, installer, notes: '説明', privateKey })
  const server = (body: string, exe: Uint8Array = installer) => vi.fn(async (u: string, _?: RequestInit) =>
    new Response(u === url ? body : new Uint8Array(exe)))
  const make = (fetch: ReturnType<typeof server>, over = {}) =>
    createUpdater({ url, publicKey: keys.publicKey, current: '0.1.0', dir: path.join(dir, 'updates'), fetch, ...over })

  it('版の新旧を数として比べる', () => {
    expect([isNewer('0.10.0', '0.9.9'), isNewer('1.0.0', '1.0.0'), isNewer('0.1.9', '0.2.0')]).toEqual([true, false, false])
    expect(['https://a.jp/x', 'http://127.0.0.1:1/x', 'http://a.jp/x', 'file:///c:/x', 'http://127.0.0.1.evil.jp/x'].map(isSafeUrl))
      .toEqual([true, true, false, false, false])
  })
  it('署名を確かめて取り込み、利用者の情報は送らない', async () => {
    const fetch = server(signed()), u = make(fetch)
    await u.check()
    expect(u.state()).toEqual({ status: 'ready', version: '0.2.0', notes: '説明' })
    expect(await readFile(await u.installer())).toEqual(installer)
    for (const [, init] of fetch.mock.calls) expect(init).toMatchObject({ credentials: 'omit' })
    expect(fetch.mock.calls.every(([, init]) => !init?.headers && !init?.body)).toBe(true)
    // 開き直しても、取り込み済みなら再び取得しない
    const again = server(signed()), v = make(again)
    await v.check()
    expect(v.state().status).toBe('ready')
    expect(again).toHaveBeenCalledTimes(1)
  })
  it('同じ版と古い版は入れない', async () => {
    for (const v of ['0.1.0', '0.0.9']) {
      const u = make(server(signed(v)))
      await u.check()
      expect(u.state().status).toBe('latest')
    }
  })
  it('別の鍵の署名や、書き換えられた情報を断る', async () => {
    const edited = JSON.parse(signed())
    edited.payload = edited.payload.replace('0.2.0', '9.9.9')
    for (const body of [signed('0.2.0', keygen().privateKey), JSON.stringify(edited), '{}', '<html>']) {
      const fetch = server(body), u = make(fetch)
      await u.check()
      expect(u.state().status).toBe('error')
      expect(fetch).toHaveBeenCalledTimes(1) // インストーラーは取得しない
      await expect(u.installer()).rejects.toThrow('準備ができていません')
    }
  })
  it('差し替えられたインストーラーを断り、残さない', async () => {
    const same = Buffer.from(installer); same[0] = 0
    for (const exe of [same, Buffer.concat([installer, installer]), installer.subarray(0, 10)]) {
      const u = make(server(signed(), exe))
      await u.check()
      expect(u.state()).toMatchObject({ status: 'error', message: expect.stringContaining('署名された情報と違います') })
    }
  })
  it('取り込んだ後に書き換えられたファイルは実行しない', async () => {
    const u = make(server(signed()))
    await u.check()
    await writeFile(await u.installer(), 'evil')
    await expect(u.installer()).rejects.toThrow('変わっています')
  })
  it('暗号化されない配布先や、範囲外の値は、署名があっても断る', () => {
    expect(() => manifest({ version: '0.2.0', url: 'http://a.jp/x.exe', installer, privateKey: keys.privateKey })).toThrow()
    expect(() => manifest({ version: '../x', url: file, installer, privateKey: keys.privateKey })).toThrow()
    expect(() => readManifest(signed(), keygen().publicKey)).toThrow('署名')
  })
  it('更新元か公開鍵がなければ、通信しない', async () => {
    const fetch = server(signed())
    for (const over of [{ url: undefined }, { publicKey: undefined }]) {
      const u = make(fetch, over)
      await u.check()
      expect(u.state().status).toBe('off')
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})
