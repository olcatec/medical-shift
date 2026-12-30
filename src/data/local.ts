import { COLLECTIONS, type CollectionName } from './schema.ts'
import type { FacilityStore, Unsubscribe } from './store.ts'

/** 保存先。Electronではファイル、テストではメモリ */
export interface Persistence {
  load(): Promise<string | null>
  save(text: string): Promise<void>
}

type Data = Record<CollectionName, Record<string, object>>
const FORMAT = 'medical-shift'
const VERSION = 1

const empty = () => Object.fromEntries(COLLECTIONS.map((c) => [c, {}])) as Data

// 日付は { $date: ISO文字列 } として保存する
export function serialize(data: Data): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, data }, function (this: any, key, value) {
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

  return {
    newId: () => crypto.randomUUID().replaceAll('-', '').slice(0, 20),
    watch: (c, next) => listen(c, () =>
      next(Object.keys(data[c]).sort().map((id) => read(c, id)) as never)),
    watchDoc: (c, id, next) => listen(c, () => next(read(c, id) as never)),
    commit(writes) {
      const job = queue.then(async () => {
        const draft: Data = { ...data }
        for (const w of writes) {
          draft[w.collection] = { ...draft[w.collection] }
          if (w.type === 'delete') delete draft[w.collection][w.id]
          else draft[w.collection][w.id] = plain(w.data)
        }
        // 書き込みに失敗したら、画面にも反映しない
        await persistence.save(serialize(draft))
        data = draft
        for (const c of new Set(writes.map((w) => w.collection))) {
          for (const emit of [...(listeners.get(c) ?? [])]) emit()
        }
      })
      queue = job.catch(() => {})
      return job
    },
  }
}

/** Vueのリアクティブなオブジェクトも、ただのデータとして複製する */
function plain<T>(v: T): T {
  if (v instanceof Date) return new Date(v) as T
  if (Array.isArray(v)) return v.map(plain) as T
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, plain(x)])) as T
  }
  return v
}
