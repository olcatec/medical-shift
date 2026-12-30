import type { Data } from './local.ts'
import type { CollectionName, Collections, WithId } from './schema.ts'

export type Unsubscribe = () => void
export type OnError = (e: Error) => void

export type Write = {
  [K in CollectionName]:
    | { type: 'set'; collection: K; id: string; data: Collections[K] }
    | { type: 'delete'; collection: K; id: string }
}[CollectionName]

/** 1つの病院のデータの読み書き。Firestore版とPC版がこれを実装する */
export interface FacilityStore {
  newId(): string
  watch<K extends CollectionName>(
    collection: K, next: (docs: WithId<Collections[K]>[]) => void, error?: OnError, filter?: Partial<Collections[K]>,
  ): Unsubscribe
  watchDoc<K extends CollectionName>(
    collection: K, id: string, next: (doc: WithId<Collections[K]> | null) => void, error?: OnError,
  ): Unsubscribe
  /** 今の内容を1回だけ読む */
  list<K extends CollectionName>(collection: K, filter?: Partial<Collections[K]>): Promise<WithId<Collections[K]>[]>
  get<K extends CollectionName>(collection: K, id: string): Promise<WithId<Collections[K]> | null>
  /** すべて成功するか、すべて失敗するかのどちらかになる */
  commit(writes: Write[]): Promise<void>
  /** 全データを読む。バックアップと移行に使う */
  readAll(): Promise<Data>
  /** 全データを置き換える。Firestore版では、途中で失敗すると一部だけ置き換わることがある。やり直せば直る */
  replaceAll(data: Data): Promise<void>
}
