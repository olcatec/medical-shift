import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sharedFunctions, withFunctions } from '../scripts/deploy.ts'
import { changedOthers, CSP, clashes, liveCommit, parseShared, sharedConfig, sharedName, sharedOnly } from '../scripts/lib/shared.ts'

const t = { project: 'common-app', database: 'shift', site: 'shift-app', origin: 'https://shift.example.jp' }
const base = () => JSON.parse(readFileSync('firebase.json', 'utf8'))

describe('別のアプリも使うプロジェクトへの反映', () => {
  it('既定のデータベースとサイトは指定できない', () => {
    expect(parseShared(t)).toEqual(t)
    for (const bad of [{ database: '(default)' }, { database: 'default' }, { database: undefined }, { site: 'common-app' }, { site: undefined }, { project: '' },
      { origin: 'http://shift.example.jp' }, { origin: 'https://shift.example.jp/' }, { origin: undefined }]) expect(() => parseShared({ ...t, ...bad })).toThrow('正しくありません')
  })
  it('反映の範囲を、専用のデータベース、サイト、関数だけにする', () => {
    const made = sharedConfig(base(), t)
    expect(made.firestore).toEqual([{ rules: 'firestore.rules', indexes: 'firestore.indexes.json', database: 'shift' }])
    expect(made.hosting).toHaveLength(1)
    expect(made.hosting[0]).toMatchObject({ site: 'shift-app', public: 'dist', headers: [...base().hosting.headers, { source: '**', headers: [{ key: 'Content-Security-Policy', value: CSP }] }] })
    expect(sharedOnly(t, [])).toBe('firestore:shift,hosting:shift-app')
    expect(sharedOnly(t, ['shiftNotify'])).toBe('functions:medical-shift:shiftNotify,firestore:shift,hosting:shift-app')
  })
  it('関数は、このアプリのものと分かる名前にし、画面への割り当ても合わせる', () => {
    const local = { database: 'shift', calendar: true, notify: { vapidKey: 'B'.repeat(87), appId: '1:123:web:abc' } }
    expect(sharedFunctions(local, t).map(sharedName)).toEqual(['shiftNotify', 'shiftNotifyDeadline', 'shiftCalendar'])
    const entry = readFileSync('src/functions/shared.ts', 'utf8')
    for (const name of sharedFunctions(local, t)) expect(entry).toContain(`${name} as ${sharedName(name)}`)
    expect(withFunctions(base(), ['calendar'], sharedName).hosting.rewrites[0].function.functionId).toBe('shiftCalendar')
    expect(() => sharedFunctions({ ...local, database: undefined }, t)).toThrow('database')
    expect(() => sharedFunctions({ ...local, mcp: true }, t)).toThrow('mcp')
    const handoff = { url: 'https://id.example.jp/auth/handoff', label: 'テストID', mark: 'shift' }, appCheck = { siteKey: '6L'.repeat(20), appId: '1:123:web:abc' }
    expect(sharedFunctions({ database: 'shift', handoff, appCheck }, t)).toEqual([])
    for (const bad of [{ url: 'http://id.example.jp/' }, { url: undefined }, { label: '' }, { mark: undefined }]) expect(() => sharedFunctions({ database: 'shift', handoff: { ...handoff, ...bad } }, t)).toThrow('handoff')
    expect(() => sharedFunctions({ database: 'shift', appCheck: { ...appCheck, appId: '' } }, t)).toThrow('appCheck')
    expect(() => sharedFunctions({ ...local, appCheck: { ...appCheck, appId: '1:123:web:zzz' } }, t)).toThrow('同じ')
  })
  it('同じ名前の関数が別のアプリにあれば見つける', () => {
    const live = [{ id: 'shiftnotify', codebase: 'func' }, { id: 'shiftCalendar', codebase: 'medical-shift' }, { id: 'other' }]
    expect(clashes(['shiftNotify', 'shiftCalendar'], live)).toEqual(['shiftnotify'])
    expect(clashes(['other'], live)).toEqual(['other'])
  })
  it('公開中の版を読む。別のアプリのサイトなら失敗する', () => {
    const a = 'a'.repeat(40), b = 'b'.repeat(40), of = (c: string, name: string) => ({ message: `medical-shift ${c}`, version: { name } })
    expect(liveCommit([])).toBeNull()
    expect(liveCommit([of(b, 'v2'), of(a, 'v1')])).toBe(b)
    // コンソールで前の版に戻したあと
    expect(liveCommit([{ version: { name: 'v1' } }, of(b, 'v2'), of(a, 'v1')])).toBe(a)
    expect(() => liveCommit([{ version: { name: 'x' } }, of(a, 'v1')])).toThrow('確かめられません')
    expect(() => liveCommit([{ message: 'medical-shift abc' }, of(a, 'v1')])).toThrow('確かめられません')
  })
  it('反映の前後で変わった、別のアプリのものを挙げる', () =>
    expect(changedOthers({ a: '1', b: '1', c: '1' }, { a: '1', b: '2', d: '1' })).toEqual(['b', 'c', 'd']))
  it('専用のプロジェクトへの反映でも、上書きの確認が必ず動く', () => {
    for (const part of [base().firestore, base().hosting]) expect(part.predeploy).toBe('node scripts/check-deploy.ts')
  })
})
