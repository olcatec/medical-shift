import { STEPS } from '../domain/setup.ts'
import { parse, type Data } from './local.ts'
import { versionId } from '../domain/versions.ts'
import { COLLECTIONS, type CollectionName, type VersionDoc } from './schema.ts'

/**
 * 読み込むファイルの検査。ほかの環境で作られたり、手で直されたりしたファイルでも、
 * 画面や自動作成が壊れるデータを保存しないようにする。知らない項目は取り除く。
 */
type Check = (v: unknown, at: string) => unknown
const fail = (at: string): never => { throw new Error(`ファイルの内容が正しくありません（${at}）`) }

const ok = (test: (v: any) => boolean): Check => (v, at) => (test(v) ? v : fail(at))
const bool = ok((v) => typeof v === 'boolean')
const num = ok((v) => typeof v === 'number' && Number.isFinite(v))
const int = (min: number, max: number) => ok((v) => Number.isInteger(v) && v >= min && v <= max)
const text = ok((v) => typeof v === 'string' && v.length > 0 && v.length <= 100)
const date = ok((v) => v instanceof Date && !Number.isNaN(v.getTime()))
const oneOf = (...values: unknown[]) => ok((v) => values.includes(v))
// Firestoreで使えない __…__ は除く
const isId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v) && !/^__.*__$/.test(v)
const id = ok(isId)
const or = (value: null | undefined, check: Check): Check => (v, at) => (v === value ? v : check(v, at))
const list = (check: Check, max: number): Check => (v, at) =>
  Array.isArray(v) && v.length <= max ? v.map((x, i) => check(x, `${at}[${i}]`)) : fail(at)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
const map = (key: (k: string) => boolean, check: Check): Check => (v, at) =>
  isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [key(k) ? k : fail(`${at}.${k}`), check(x, `${at}.${k}`)])) : fail(at)
const object = (fields: Record<string, Check>): Check => (v, at) => isObject(v)
  ? Object.fromEntries(Object.entries(fields).map(([k, check]) => [k, check(v[k], `${at}.${k}`)]).filter(([, x]) => x !== undefined))
  : fail(at)

const isMonth = (k: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k)
const isDay = (k: string) => /^([1-9]|[12]\d|3[01])$/.test(k)
const kinds = (check: Check) => object({ weekday: check, saturday: check, sunday: check, holiday: check })
const cell = object({ sectionId: or(null, id), night: bool, after: bool, onCall: or(null, id) })
const rows = map(isId, list(cell, 31))
const named = object({ id, name: text })
const version = int(1, 9999)
const memo = ok((v) => typeof v === 'string' && v.length <= 300)
const snapshot = { rows, staff: list(named, 1000), sections: list(named, 100) }
const changes = list(object({ version, at: date, note: memo, staff: map(isId, list(object({ day: int(1, 31), before: memo, after: memo }), 31)) }), 20)

const DOCS: Record<CollectionName, { key: (k: string) => boolean; check: Check }> = {
  staff: { key: isId, check: object({ name: text, order: num, active: bool }) },
  skills: { key: isId, check: object({
    levels: map(isId, int(0, 3)), canNight: bool, keepSection: bool, canOnCall: or(undefined, bool) }) },
  affinities: { key: isId, check: object({ a: id, b: id, strength: oneOf('avoid', 'strong') }) },
  settings: { key: (k) => k === 'main', check: object({
    sections: list(object({
      id, name: text, demand: kinds(object({ need: int(0, 99) })), absorbsSurplus: or(undefined, bool),
      onCall: or(undefined, object({ need: kinds(int(0, 99)), skipLevel: oneOf(2, 3, null) })),
    }), 100),
    night: object({ need: int(0, 99), includesDay: bool, minGap: int(1, 31),
      skills: list(object({ sectionId: id, minLevel: int(0, 3), count: int(0, 99) }), 100) }),
    maxConsecutive: int(1, 31), maxOffCut: or(undefined, int(0, 31)), setupStep: oneOf(null, ...STEPS),
  }) },
  periods: { key: isMonth, check: object({ deadline: or(null, date), offTarget: int(0, 31) }) },
  requests: { key: (k) => isMonth(k.slice(0, 7)) && k[7] === '_' && isId(k.slice(8)), check: object({
    month: ok(isMonth as (v: unknown) => boolean), staffId: id, days: map(isDay, oneOf('off', 'offWish', 'workWish', 'noNight')) }) },
  drafts: { key: isMonth, check: object({ rows, locks: map(isId, list(int(0, 30), 31)), updatedAt: date }) },
  schedules: { key: isMonth, check: object({ ...snapshot, updatedAt: date, version: or(undefined, version), changes: or(undefined, changes) }) },
  versions: { key: (k) => /^\d{4}-(0[1-9]|1[0-2])_\d{3,4}$/.test(k), check: object({
    ...snapshot, month: ok(isMonth as (v: unknown) => boolean), version, publishedAt: date, publishedBy: memo, note: memo }) },
}

/** 書き出したファイルを読み、検査済みのデータにする */
export function parseImport(source: string): Data {
  let data: Data
  try {
    data = parse(source)
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('このアプリのデータファイルではありません')
    throw e
  }
  const clean = Object.fromEntries(COLLECTIONS.map((c) => [c, map(DOCS[c].key, DOCS[c].check)(data[c], c)])) as Data
  for (const [key, r] of Object.entries(clean.requests) as [string, { month: string; staffId: string }][]) {
    if (key !== `${r.month}_${r.staffId}`) fail(`requests.${key}`)
  }
  for (const [key, v] of Object.entries(clean.versions) as [string, VersionDoc][]) if (key !== versionId(v.month, v.version)) fail(`versions.${key}`)
  return clean
}

/** 置き換える前に、中身を確かめるための要約 */
export function summarize(data: Data) {
  const months = (c: CollectionName) => new Set(Object.keys(data[c]).map((k) => k.slice(0, 7))).size
  const staff = Object.values(data.staff) as { active: boolean }[]
  return { staff: staff.length, sections: (data.settings.main as { sections: unknown[] } | undefined)?.sections.length ?? 0,
    requests: months('requests'), drafts: months('drafts'), schedules: months('schedules') }
}
