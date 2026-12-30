import { plain } from './plain.ts'
import { COLLECTIONS, type CollectionName } from './schema.ts'
import type { FacilityStore, Unsubscribe } from './store.ts'

/** 保存先。Electronではファイル、テストではメモリ */
export interface Persistence {
  load(): Promise<string | null>
  save(text: string): Promise<void>
}

export type Data = Record<CollectionName, Record<string, object>>
const FORMAT = 'medical-shift'
const VERSION = 1

const empty = () => Object.fromEntries(COLLECTIONS.map((c) => [c, {}])) as Data

// 日付は { $date: ISO文字列 } として保存する
export function serialize(data: Data, exportedAt?: Date): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, exportedAt, data }, function (this: any, key, value) {
    return this[key] instanceof Date ? { $date: this[key].toISOString() } : value
  })
}
export function parse(text: string): Data {
  const file = JSON.parse(text, (_, v) =>
    v && typeof v === 'object' && typeof v.$date === 'string' ? new Date(v.$date) : v)
  if (file?.format !== FORMAT) throw new Error('このアプリのデータファイルではありません')
  if (file.version !== VERSION) throw new Error('新しいバージョンで作成されたデータです。アプリを更新してください')
  return { ...empty(), ...file.data }
}

/** 1台のPCで使う保存処理。全データをメモリに持ち、変更のたびに書き出す */
export async function openLocalStore(persistence: Persistence): Promise<FacilityStore> {
  const text = await persistence.load()
  let data = text === null ? empty() : parse(text)
  const listeners = new Map<CollectionName, Set<() => void>>()
  let queue: Promise<unknown> = Promise.resolve()

  const listen = (c: CollectionName, emit: () => void): Unsubscribe => {
    const set = listeners.get(c) ?? new Set()
    listeners.set(c, set.add(emit))
    queueMicrotask(() => { if (set.has(emit)) emit() })
    return () => { set.delete(emit) }
  }
  const read = (c: CollectionName, id: string) => {
    const doc = data[c][id]
    return doc ? { ...structuredClone(doc), id } : null
  }

  const list = (c: CollectionName, filter: object = {}) => Object.keys(data[c]).sort().map((id) => read(c, id))
    .filter((doc) => Object.entries(filter).every(([k, v]) => (doc as Record<string, unknown>)[k] === v)) as never

  /** 書き込みに失敗したら、画面にも反映しない */
  const update = (make: () => Data, changed: readonly CollectionName[]) => {
    const job = queue.then(async () => {
      const next = make()
      await persistence.save(serialize(next))
      data = next
      for (const c of changed) for (const emit of [...(listeners.get(c) ?? [])]) emit()
    })
    queue = job.catch(() => {})
    return job
  }

  return {
    newId: () => crypto.randomUUID().replaceAll('-', '').slice(0, 20),
    watch: (c, next, _, filter) => listen(c, () => next(list(c, filter))),
    watchDoc: (c, id, next) => listen(c, () => next(read(c, id) as never)),
    list: async (c, filter) => { await queue; return list(c, filter) },
    get: async (c, id) => { await queue; return read(c, id) as never },
    modify: (c, id, change) => update(() => ({ ...data, [c]: { ...data[c], [id]: plain(change(structuredClone(data[c][id] ?? null) as never)) } }), [c]),
    commit: (writes) => update(() => {
      const draft: Data = { ...data }
      for (const w of writes) {
        draft[w.collection] = { ...draft[w.collection] }
        if (w.type === 'delete') delete draft[w.collection][w.id]
        else draft[w.collection][w.id] = plain(w.data)
      }
      return draft
    }, [...new Set(writes.map((w) => w.collection))]),
    async readAll() {
      await queue
      return structuredClone(data)
    },
    replaceAll: (next) => update(() => plain(next), COLLECTIONS),
  }
}
