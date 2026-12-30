import {
  collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, Timestamp, where, writeBatch, type DocumentData, type Firestore, type WriteBatch,
} from 'firebase/firestore'
import { plain } from './plain.ts'
import { COLLECTIONS } from './schema.ts'
import type { Data } from './local.ts'
import type { FacilityStore } from './store.ts'

/** FirestoreのTimestampをDateへ直す */
export function fromFirestore<T>(v: unknown): T {
  if (v instanceof Timestamp) return v.toDate() as T
  if (Array.isArray(v)) return v.map(fromFirestore) as T
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromFirestore(x)])) as T
  }
  return v as T
}

/** 1回の書き込みの上限（500件、10MB）に対して、余裕を持たせた区切り */
const BATCH = { docs: 400, chars: 2_000_000 }

/** onPending には、サーバーにまだ届いていない保存の増減（+1 / -1）を知らせる */
export function openFirestoreStore(db: Firestore, facilityId: string, onPending = (_: 1 | -1) => {}): FacilityStore {
  const col = (name: string) => collection(db, 'facilities', facilityId, name)
  const decode = (id: string, data: DocumentData) => ({ ...fromFirestore<object>(data), id }) as never
  const filtered = (c: string, filter: object) => query(col(c), ...Object.entries(filter).map(([k, v]) => where(k, '==', v)))
  const fail = (e: Error) => console.error(e)
  async function send(fill: (batch: WriteBatch) => void) {
    const batch = writeBatch(db)
    fill(batch)
    onPending(1)
    try {
      await batch.commit()
    } finally {
      onPending(-1)
    }
  }
  /** 手元の控えは一部だけのことがあるため、必ずサーバーから読む */
  const readAll = async () => Object.fromEntries(await Promise.all(COLLECTIONS.map(async (c) =>
    [c, Object.fromEntries((await getDocsFromServer(col(c))).docs.map((d) => [d.id, fromFirestore<object>(d.data())]))]))) as Data
  return {
    readAll,
    async replaceAll(data) {
      const now = await readAll()
      type Op = { size: number; apply: (b: WriteBatch) => void }
      const ops: Op[] = COLLECTIONS.flatMap((c) => Object.entries(data[c]).map(([id, v]): Op =>
        ({ size: JSON.stringify(v).length, apply: (b) => b.set(doc(col(c), id), plain(v)) })))
      // 先に書いてから消す。途中で失敗しても、データが減るだけの状態にしないため
      ops.push(...COLLECTIONS.flatMap((c) => Object.keys(now[c]).filter((id) => !(id in data[c])).map((id): Op =>
        ({ size: 0, apply: (b) => b.delete(doc(col(c), id)) }))))
      while (ops.length > 0) {
        let n = 0
        for (let size = 0; n < ops.length && n < BATCH.docs && (n === 0 || size + ops[n]!.size <= BATCH.chars); n++) size += ops[n]!.size
        const part = ops.splice(0, n)
        await send((b) => { for (const op of part) op.apply(b) })
      }
    },
    newId: () => doc(col('staff')).id,
    watch: (c, next, error = fail, filter = {}) =>
      onSnapshot(filtered(c, filter), (s) => next(s.docs.map((d) => decode(d.id, d.data()))), error),
    watchDoc: (c, id, next, error = fail) =>
      onSnapshot(doc(col(c), id), (d) => next(d.exists() ? decode(d.id, d.data()) : null), error),
    list: async (c, filter = {}) => (await getDocsFromServer(filtered(c, filter))).docs.map((d) => decode(d.id, d.data())),
    async get(c, id) {
      const d = await getDocFromServer(doc(col(c), id))
      return d.exists() ? decode(d.id, d.data()) : null
    },
    modify: (c, id, change) => runTransaction(db, async (t) => {
      const ref = doc(col(c), id), now = await t.get(ref)
      t.set(ref, plain(change(now.exists() ? fromFirestore(now.data()) : null)))
    }),
    commit: (writes) => send((batch) => {
      for (const w of writes) {
        const ref = doc(col(w.collection), w.id)
        if (w.type === 'delete') batch.delete(ref)
        else batch.set(ref, plain(w.data))
      }
    }),
  }
}
