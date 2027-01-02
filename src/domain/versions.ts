import type { ScheduleDoc, VersionDoc, WithId } from '../data/schema.ts'
import type { Write } from '../data/store.ts'
import { cellText } from './label.ts'
import { isOff } from './check.ts'
import type { Cell } from './types.ts'

type Named = { id: string; name: string }
/** シフト表の控え。あとで部門や氏名を変えても過去の表が変わらないよう、名前も残す */
export interface Snapshot { rows: Record<string, Cell[]>; staff: Named[]; sections: Named[] }

/** 1日の予定の変更。day は1〜31、before と after は「透析・当直」のような表記 */
export interface ShiftChange { day: number; before: string; after: string }
/** ある版で変わった予定。staff のキーはスタッフID */
export interface ChangeLog { version: number; at: Date; note: string; staff: Record<string, ShiftChange[]> }

/** スタッフに見せる変更の記録は、直近の版だけを残す。すべての版は versions にある */
const KEEP = 5
export const versionId = (month: string, version: number) => `${month}_${String(version).padStart(3, '0')}`
const same = (a: Cell, b: Cell) => a.sectionId === b.sectionId && a.night === b.night && a.after === b.after && a.onCall === b.onCall
const blank = (c: Cell) => isOff(c) && c.onCall === null

/** 2つの表で違う予定を、人ごとに並べる。片方の表にいない人は、勤務のある日だけを出す */
export function diffShifts(before: Snapshot, after: Snapshot): Record<string, ShiftChange[]> {
  const out: Record<string, ShiftChange[]> = {}
  const text = (c: Cell | undefined, s: Snapshot) => (c ? cellText(c, s.sections).join('・') : 'なし')
  for (const { id } of [...after.staff, ...before.staff.filter((s) => !after.staff.some((x) => x.id === s.id))]) {
    const a = before.rows[id], b = after.rows[id]
    const changes = Array.from({ length: Math.max(a?.length ?? 0, b?.length ?? 0) }, (_, d) => [a?.[d], b?.[d], d + 1] as const)
      .filter(([x, y]) => (x && y ? !same(x, y) : !blank((x ?? y)!)))
      .map(([x, y, day]) => ({ day, before: text(x, before), after: text(y, after) }))
    if (changes.length) out[id] = changes
  }
  return out
}

export interface PublishInput {
  month: string
  snapshot: Snapshot
  /** 公開中のシフト */
  published: ScheduleDoc | null
  /** この月の、これまでの版 */
  versions: VersionDoc[]
  note: string
  by: string
  now: Date
}
/** 比べる相手。公開を取り消したあとは、最後に公開した版 */
export const lastPublished = (published: Snapshot | null, versions: VersionDoc[]): Snapshot | null =>
  published ?? versions.reduce<VersionDoc | null>((a, v) => (a && a.version > v.version ? a : v), null)

/** 公開の保存内容。公開中のシフトを差し替え、控えを1つ足す */
export function publishWrites({ month, snapshot, published, versions, note, by, now }: PublishInput): { version: number; writes: Write[] } {
  const { rows, staff, sections } = snapshot
  const writes: Write[] = []
  const add = (v: VersionDoc) => writes.push({ type: 'set', collection: 'versions', id: versionId(month, v.version), data: v })
  let last = Math.max(published?.version ?? 0, ...versions.map((v) => v.version))
  // 版の管理を始める前に公開したシフトも、控えに残す
  if (published && !published.version) {
    add({ month, version: ++last, rows: published.rows, staff: published.staff, sections: published.sections, publishedAt: published.updatedAt, publishedBy: '', note: '' })
  }
  const version = last + 1, before = lastPublished(published, versions)
  const log = before ? [{ version, at: now, note, staff: diffShifts(before, snapshot) }] : []
  add({ month, version, rows, staff, sections, publishedAt: now, publishedBy: by, note })
  writes.push({ type: 'set', collection: 'schedules', id: month,
    data: { rows, staff, sections, updatedAt: now, version, changes: [...log, ...(published?.changes ?? [])].slice(0, KEEP) } })
  return { version, writes }
}

/** 最近の変更をまとめ、最初と最後が違う日だけを返す */
export function netChanges(logs: ChangeLog[], staffId: string): ShiftChange[] {
  const days = new Map<number, ShiftChange>()
  for (const log of logs.toSorted((a, b) => a.version - b.version)) {
    for (const c of log.staff[staffId] ?? []) days.set(c.day, { ...c, before: days.get(c.day)?.before ?? c.before })
  }
  return [...days.values()].filter((c) => c.before !== c.after).sort((a, b) => a.day - b.day)
}

const names = (x: Named[]) => x.map(({ id, name }) => ({ id, name }))
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)
/** 保存の仕方で項目の順番が変わっても、同じ内容なら同じとみなす */
export const sameSnapshot = (a: Snapshot, b: Snapshot) =>
  canonical([a.rows, a.staff, a.sections]) === canonical([b.rows, b.staff, b.sections])
export const newestFirst = (v: WithId<VersionDoc>[]) => v.toSorted((a, b) => b.version - a.version)
export const snapshotOf = (rows: Snapshot['rows'], staff: Named[], sections: Named[]): Snapshot => ({ rows, staff: names(staff), sections: names(sections) })
