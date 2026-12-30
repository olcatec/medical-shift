import {
  collection, doc, onSnapshot, query, Timestamp, where, writeBatch, type DocumentData, type Firestore,
} from 'firebase/firestore'
import { plain } from './plain.ts'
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

/** onPending には、サーバーにまだ届いていない保存の増減（+1 / -1）を知らせる */
export function openFirestoreStore(db: Firestore, facilityId: string, onPending = (_: 1 | -1) => {}): FacilityStore {
  const col = (name: string) => collection(db, 'facilities', facilityId, name)
  const decode = (id: string, data: DocumentData) => ({ ...fromFirestore<object>(data), id }) as never
  const fail = (e: Error) => console.error(e)
  return {
    newId: () => doc(col('staff')).id,
    watch: (c, next, error = fail, filter = {}) =>
      onSnapshot(query(col(c), ...Object.entries(filter).map(([k, v]) => where(k, '==', v))), (s) => next(s.docs.map((d) => decode(d.id, d.data()))), error),
    watchDoc: (c, id, next, error = fail) =>
      onSnapshot(doc(col(c), id), (d) => next(d.exists() ? decode(d.id, d.data()) : null), error),
    async commit(writes) {
      const batch = writeBatch(db)
      for (const w of writes) {
        const ref = doc(col(w.collection), w.id)
        if (w.type === 'delete') batch.delete(ref)
        else batch.set(ref, plain(w.data))
      }
      onPending(1)
      try {
        await batch.commit()
      } finally {
        onPending(-1)
      }
    },
  }
}
