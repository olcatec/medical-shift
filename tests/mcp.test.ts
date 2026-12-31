import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import loadHighs from 'highs'
import { afterEach, describe, expect, it } from 'vitest'
import { listen, NOT_RUNNING, request } from '../electron/bridge.js'
import { functionsOf, onlyOf, withFunctions } from '../scripts/deploy.ts'
import { openLocalStore } from '../src/data/local.ts'
import { addMonths, daysOfMonth, thisMonth } from '../src/domain/calendar.ts'
import { defaultSettings, newSection } from '../src/domain/setup.ts'
import { redirectMatches } from '../src/mcp/oauth.ts'
import { callTool, toolsFor, type ToolContext } from '../src/mcp/tools.ts'
import { solve } from '../src/solver/solve.ts'

const month = addMonths(thisMonth(), 1), tomorrow = new Date(Date.now() + 86_400_000)

/** 透析だけの病院。s0〜s2 が責任者 */
async function facility(over: Partial<ToolContext> = {}) {
  const store = await openLocalStore({ load: async () => null, save: async () => {} })
  const dialysis = newSection('dialysis', '透析', { weekday: 2, saturday: 1, holiday: 1 })
  await store.commit([
    { type: 'set', collection: 'settings', id: 'main', data: { ...defaultSettings(), setupStep: null, sections: [dialysis], night: { need: 1, includesDay: true, minGap: 3, skills: [] } } },
    { type: 'set', collection: 'periods', id: month, data: { deadline: tomorrow, offTarget: 8 } },
    ...Array.from({ length: 8 }, (_, i) => [
      { type: 'set' as const, collection: 'staff' as const, id: `s${i}`, data: { name: `技士${i}`, order: i, active: true } },
      { type: 'set' as const, collection: 'skills' as const, id: `s${i}`, data: { levels: { dialysis: i < 3 ? 3 as const : 2 as const }, canNight: true, canOnCall: true, keepSection: false } },
    ]).flat(),
  ])
  const context: ToolContext = { store, role: 'admin', staffId: null, facilityName: 'テスト病院', solve: async (p) => solve(await loadHighs(), p, { timeLimit: 20 }), ...over }
  return { store, context, call: (name: string, args: object = {}) => callTool(context, name, args) }
}
const names = (role: ToolContext['role'], staffId: string | null) => toolsFor({ role, staffId }).map((t) => t.name)

describe('AIから使える操作', () => {
  it('権限に応じて、使える操作だけを見せる', async () => {
    expect(names('staff', 's1')).toEqual(['get_overview', 'get_schedule', 'get_my_requests', 'set_my_requests'])
    expect(names('staff', null)).toEqual(['get_overview', 'get_schedule'])
    expect(names('scheduler', null)).toEqual(names('admin', null))
    expect(names('admin', null)).toContain('create_draft')
    const { call } = await facility({ role: 'staff', staffId: 's1' })
    for (const name of ['list_staff', 'get_requests', 'set_requests', 'get_draft', 'create_draft', 'edit_draft', 'publish']) {
      await expect(call(name, { month })).rejects.toThrow('この操作は使えません')
    }
  })

  it('スタッフは、募集中の月の自分の希望だけを出せる', async () => {
    const { store, call } = await facility({ role: 'staff', staffId: 's1' })
    expect(await call('get_my_requests', { month })).toContain('未提出')
    await call('set_my_requests', { month, changes: [{ day: 5, type: 'off' }, { day: 12, type: 'noNight' }] })
    expect(await call('set_my_requests', { month, changes: [{ day: 5, type: 'none' }, { day: 6, type: 'offWish' }] })).toContain('6日 できれば休み、12日 当直・オンコール免除')
    expect((await store.list('requests')).map((r) => [r.id, r.days])).toEqual([[`${month}_s1`, { 6: 'offWish', 12: 'noNight' }]])
    await expect(call('set_my_requests', { month, changes: [{ day: 5, type: 'off', staffId: 's2' }] })).rejects.toThrow('指定が正しくありません')
    await expect(call('set_my_requests', { month: addMonths(month, 1), changes: [{ day: 5, type: 'off' }] })).rejects.toThrow('まだ募集していません')
    await store.commit([{ type: 'set', collection: 'periods', id: month, data: { deadline: new Date(0), offTarget: 8 } }])
    await expect(call('set_my_requests', { month, changes: [{ day: 5, type: 'off' }] })).rejects.toThrow('締め切りました')
  })

  it('月にない日や、いないスタッフを断る', async () => {
    const { call } = await facility()
    await expect(call('set_requests', { month: `${Number(month.slice(0, 4)) + 1}-02`, staffId: 's1', changes: [{ day: 31, type: 'off' }] })).rejects.toThrow('31日はありません')
    await expect(call('set_requests', { month, staffId: 'x', changes: [{ day: 3, type: 'off' }] })).rejects.toThrow('スタッフはいません')
    await expect(call('get_requests', { month: '2027-13' })).rejects.toThrow('指定が正しくありません')
  })

  it('下書きを作り、直し、作り直しても直した予定が残る。公開はされない', async () => {
    const { store, call } = await facility()
    await expect(call('get_draft', { month })).resolves.toContain('下書きはありません')
    await call('set_requests', { month, staffId: 's0', changes: [{ day: 10, type: 'off' }] })
    const made = await call('create_draft', { month })
    expect(made).toContain('公開は人が')
    expect(made).not.toContain('【違反】')
    expect((await store.get('drafts', month))!.rows.s0![9]).toMatchObject({ sectionId: null, night: false, onCall: null })

    const d = daysOfMonth(month).findIndex((x, i) => x.kind === 'weekday' && i > 14)
    const edited = await call('edit_draft', { month, changes: [{ staffId: 's3', day: d + 1, sectionId: 'dialysis', night: true }] })
    expect(edited).toContain('技士3')
    let draft = (await store.get('drafts', month))!
    expect(draft.rows.s3![d]).toMatchObject({ sectionId: 'dialysis', night: true })
    expect(draft.rows.s3![d + 1]!.after).toBe(true)
    expect(draft.locks.s3).toEqual([d])
    await call('create_draft', { month })
    draft = (await store.get('drafts', month))!
    expect(draft.rows.s3![d]).toMatchObject({ sectionId: 'dialysis', night: true })
    expect(await store.list('schedules')).toEqual([])
    expect(await call('get_schedule', { month })).toContain('まだ公開されていません')

    // 成り立たない予定は、何も保存せずに断る
    const bad = [
      [{ staffId: 's3', day: d + 2, sectionId: 'dialysis' }, '明け'], [{ staffId: 's3', day: d + 1, sectionId: null, night: true }, '日中の部門も'],
      [{ staffId: 's3', day: 1, sectionId: 'none' }, '部門「none」'], [{ staffId: 'none', day: 1, sectionId: null }, 'スタッフ「none」'],
      [{ staffId: 's3', day: d + 1, sectionId: 'dialysis', night: true, onCall: 'dialysis' }, '同時に'],
    ] as const
    for (const [change, message] of bad) await expect(call('edit_draft', { month, changes: [{ staffId: 's4', day: 3, sectionId: null }, change] })).rejects.toThrow(message)
    expect(await store.get('drafts', month)).toEqual(draft)
  })

  it('同時に頼まれた変更は、どちらも残る', async () => {
    const { store, call } = await facility()
    // 自動作成の結果によっては、直す日が当直明けになって断られるため、空の下書きから始める
    await store.commit([{ type: 'set', collection: 'drafts', id: month, data: { rows: {}, locks: {}, updatedAt: new Date(1) } }])
    await Promise.all([['s4', 3], ['s5', 4]].map(([staffId, day]) => call('edit_draft', { month, changes: [{ staffId, day, sectionId: null }] })))
    expect((await store.get('drafts', month))!.locks).toMatchObject({ s4: [2], s5: [3] })
    await Promise.all([5, 6].map((day) => call('set_requests', { month, staffId: 's1', changes: [{ day, type: 'off' }] })))
    expect((await store.get('requests', `${month}_s1`))!.days).toEqual({ 5: 'off', 6: 'off' })
  })
  it('自動作成の間に人が直した下書きは、消さない', async () => {
    const edit = { rows: { s1: [] }, locks: {}, updatedAt: new Date(1) }
    const { store, call } = await facility({ solve: async (p) => {
      const result = await solve(await loadHighs(), p, { timeLimit: 20 })
      await store.commit([{ type: 'set', collection: 'drafts', id: month, data: edit }])
      return result
    } })
    await expect(call('create_draft', { month })).rejects.toThrow('保存しませんでした')
    expect(await store.get('drafts', month)).toMatchObject(edit)
  })
})

describe('PC版のアプリとの橋渡し', () => {
  const dirs: string[] = []
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
  const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'medical-shift-')); dirs.push(d); return d }

  it('頼みと結果、失敗の理由が届く。閉じると使えない', async () => {
    const dir = temp()
    await expect(request(dir, 'x', {})).rejects.toThrow(NOT_RUNNING)
    const stop = await listen(dir, async (name: string, args: { n: number }) => { if (name === 'bad') throw new Error('できません'); return `${name}:${'あ\n'.repeat(args.n)}` })
    expect(await request(dir, 'ok', { n: 50_000 })).toBe(`ok:${'あ\n'.repeat(50_000)}`)
    await expect(request(dir, 'bad', {})).rejects.toThrow('できません')
    await stop()
    await expect(request(dir, 'ok', { n: 1 })).rejects.toThrow(NOT_RUNNING)
  })
  it('合言葉が違うと応じない', async () => {
    const dir = temp()
    let called = false
    const stop = await listen(dir, async () => { called = true; return '' })
    const { address } = JSON.parse(readFileSync(path.join(dir, 'mcp.json'), 'utf8'))
    const { connect } = await import('node:net')
    const reply = await new Promise<string>((resolve) => {
      let text = ''
      const s = connect(address, () => s.write('{"token":"wrong","name":"x"}\n'))
      s.on('data', (d) => { text += d }).on('error', () => {}).on('close', () => resolve(text))
    })
    expect([reply, called]).toEqual(['', false])
    await stop()
  })
})

describe('クラウド版の接続', () => {
  it('戻り先は完全に一致するものだけ。自分のPC宛てはポートだけ違ってよい', () => {
    const web = 'https://claude.ai/api/mcp/auth_callback', local = 'http://localhost/callback'
    expect(redirectMatches(web, web)).toBe(true)
    expect(redirectMatches(local, 'http://localhost:3118/callback')).toBe(true)
    for (const [a, b] of [[web, `${web}/x`], [web, 'https://claude.ai:444/api/mcp/auth_callback'], [local, 'http://localhost:1/other'], [local, 'http://127.0.0.1:1/callback'],
      [local, 'http://localhost.evil.example/callback'], [local, 'https://localhost:1/callback'], [local, 'http://a@localhost:1/callback'], [local, 'http://localhost:1/callback#x']] as const) {
      expect(redirectMatches(a, b)).toBe(false)
    }
  })
  it('反映の設定は、画面への割り当てを残したまま接続口を加える', () => {
    const base = JSON.parse(readFileSync('firebase.json', 'utf8')), made = withFunctions(base, ['mcp'])
    expect(made.hosting.rewrites.at(-1)).toEqual({ source: '**', destination: '/index.html' })
    expect(made.hosting.rewrites[0]).toEqual({ source: '/mcp', function: { functionId: 'mcp', region: 'asia-northeast1' } })
    expect(made.hosting.headers).toEqual(base.hosting.headers)
    expect(base.functions).toBeUndefined()
    expect(withFunctions(base, ['notify']).hosting.rewrites).toEqual(base.hosting.rewrites)
    expect(withFunctions(base, ['calendar']).hosting.rewrites).toEqual([{ source: '/calendar/**', function: { functionId: 'calendar', region: 'asia-northeast1' } }, ...base.hosting.rewrites])
  })
  it('設定で有効にした関数だけを反映する', () => {
    const notify = { vapidKey: 'B'.repeat(87), appId: '1:123:web:abc' }
    expect(onlyOf(functionsOf({}))).toBe('firestore,hosting')
    expect(onlyOf(functionsOf({ mcp: true }))).toBe('functions:medical-shift:mcp,firestore,hosting')
    expect(functionsOf({ mcp: true, notify })).toEqual(['mcp', 'notify', 'notifyDeadline'])
    expect(functionsOf({ calendar: true })).toEqual(['calendar'])
    for (const bad of [{ ...notify, vapidKey: '' }, { ...notify, vapidKey: 'https://example.com' }, { vapidKey: notify.vapidKey }]) expect(() => functionsOf({ notify: bad })).toThrow('正しくありません')
  })
  it('接続口が使うライブラリの版は、本体とそろえる', () => {
    const root = JSON.parse(readFileSync('package.json', 'utf8')), all = { ...root.dependencies, ...root.devDependencies }
    for (const [name, version] of Object.entries(JSON.parse(readFileSync('functions/package.json', 'utf8')).dependencies)) expect([name, all[name]]).toEqual([name, version])
  })
})
