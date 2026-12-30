import { expect, it } from 'vitest'
import { serialize } from '../src/data/local.ts'
import type { FacilityStore } from '../src/data/store.ts'
import { parseImport } from '../src/data/transfer.ts'
import { sample } from './helpers.ts'

/** Firestore版とPC版が同じ動きをすることを確かめる共通テスト */
export function storeContract(open: () => Promise<FacilityStore>) {
  const until = <T>(watch: (next: (v: T) => void) => () => void, ok: (v: T) => boolean) =>
    new Promise<T>((resolve) => {
      const stop: () => void = watch((v) => { if (ok(v)) { queueMicrotask(() => stop()); resolve(v) } })
    })
  const staff = (name: string, order = 0) => ({ name, order, active: true })

  it('保存した内容が、監視中の一覧と単体に届く', async () => {
    const s = await open()
    const id = s.newId()
    const list = until<{ id: string; name: string }[]>((n) => s.watch('staff', n), (v) => v.length === 1)
    const one = until<{ name: string } | null>((n) => s.watchDoc('staff', id, n), (v) => v !== null)
    await s.commit([{ type: 'set', collection: 'staff', id, data: staff('A') }])
    expect(await list).toEqual([{ id, ...staff('A') }])
    expect(await one).toEqual({ id, ...staff('A') })
  })

  it('ない文書は null、空の一覧は [] になる', async () => {
    const s = await open()
    expect(await until((n) => s.watchDoc('settings', 'main', n), () => true)).toBeNull()
    expect(await until((n) => s.watch('drafts', n), () => true)).toEqual([])
  })

  it('日付とシフト表をそのまま復元する', async () => {
    const s = await open()
    const period = { deadline: new Date('2026-12-20T14:59:59Z'), offTarget: 12 }
    const draft = { rows: { s1: [{ sectionId: 'or', night: true, after: false, onCall: null }] }, locks: { s1: [0] }, updatedAt: new Date('2026-12-25T00:00:00Z') }
    await s.commit([
      { type: 'set', collection: 'periods', id: '2027-01', data: period },
      { type: 'set', collection: 'drafts', id: '2027-01', data: draft },
    ])
    expect(await until((n) => s.watchDoc('periods', '2027-01', n), (v) => v !== null)).toEqual({ id: '2027-01', ...period })
    expect(await until((n) => s.watchDoc('drafts', '2027-01', n), (v) => v !== null)).toEqual({ id: '2027-01', ...draft })
  })

  it('条件に合う文書だけを監視する', async () => {
    const s = await open()
    const set = (month: string) => ({ type: 'set' as const, collection: 'requests' as const, id: `${month}_a`, data: { month, staffId: 'a', days: {} } })
    await s.commit([set('2027-01'), set('2027-02')])
    const v = await until<{ id: string }[]>((n) => s.watch('requests', n, undefined, { month: '2027-02' }), (x) => x.length > 0)
    expect(v.map((x) => x.id)).toEqual(['2027-02_a'])
    expect(await s.list('requests', { month: '2027-02' })).toEqual(v)
    expect(await s.get('requests', '2027-02_a')).toEqual(v[0])
    expect(await s.get('requests', '2027-03_a')).toBeNull()
  })

  it('全データを書き出し、別の保存先へそのまま移せる', async () => {
    const [from, to] = [await open(), await open()]
    const source = parseImport(serialize(await sample(500)))
    await from.replaceAll(source)
    const file = serialize(await from.readAll(), new Date())
    expect(parseImport(file)).toEqual(source)

    await to.commit([{ type: 'set', collection: 'staff', id: 'old', data: staff('消える人') }])
    const seen = until<{ id: string }[]>((n) => to.watch('staff', n), (v) => v.length === 30 && !v.some((x) => x.id === 'old'))
    await to.replaceAll(parseImport(file))
    await seen
    expect(await to.readAll()).toEqual(source)
  })

  it('同時に書き換えても、互いの変更が消えない', async () => {
    const s = await open()
    const add = (day: number) => s.modify('requests', '2027-01_a', (now) => ({ month: '2027-01', staffId: 'a', days: { ...now?.days, [day]: 'off' } }))
    await Promise.all([add(1), add(2), add(3)])
    expect((await s.get('requests', '2027-01_a'))!.days).toEqual({ 1: 'off', 2: 'off', 3: 'off' })
    await expect(s.modify('requests', '2027-01_a', () => { throw new Error('やめる') })).rejects.toThrow('やめる')
    expect(Object.keys((await s.get('requests', '2027-01_a'))!.days)).toHaveLength(3)
  })

  it('複数の変更と削除をまとめて反映する', async () => {
    const s = await open()
    await s.commit([
      { type: 'set', collection: 'staff', id: 'a', data: staff('A') },
      { type: 'set', collection: 'staff', id: 'b', data: staff('B') },
    ])
    await s.commit([
      { type: 'delete', collection: 'staff', id: 'a' },
      { type: 'set', collection: 'staff', id: 'b', data: staff('B2', 1) },
    ])
    const v = await until<{ id: string }[]>((n) => s.watch('staff', n), (x) => x.length === 1)
    expect(v).toEqual([{ id: 'b', ...staff('B2', 1) }])
  })
}
