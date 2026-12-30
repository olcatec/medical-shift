import { describe, expect, it } from 'vitest'
import { serialize, type Data } from '../src/data/local.ts'
import { parseImport, summarize } from '../src/data/transfer.ts'
import { applyPreset, defaultSettings, PRESETS } from '../src/domain/setup.ts'
import { sample } from './helpers.ts'

const edited = async (f: (d: any) => void) => { const d = await sample(); f(d); return () => parseImport(serialize(d as Data)) }

describe('データの読み込み', () => {
  it('書き出したファイルを、日付も含めてそのまま読める', async () => {
    const data = await sample(60)
    expect(parseImport(serialize(data, new Date()))).toEqual(data)
    expect(summarize(data)).toEqual({ staff: 30, sections: 6, requests: 3, drafts: 1, schedules: 1 })
  })
  it('初期設定のどの段階の設定も読める', async () => {
    for (const id of Object.keys(PRESETS)) {
      const read = await edited((d) => { d.settings.main = applyPreset(defaultSettings(), id) })
      expect((read().settings.main as { setupStep: string }).setupStep).toBe('facility')
    }
  })
  it('関係のないファイルや、新しい版のファイルを断る', () => {
    for (const text of ['', 'こんにちは', '{}', 'null', '[]']) expect(() => parseImport(text)).toThrow('データファイルではありません')
    expect(() => parseImport('{"format":"medical-shift","version":2,"data":{}}')).toThrow('更新してください')
  })
  it.each<[string, (d: any) => void, string]>([
    ['習熟度が範囲外', (d) => { Object.values<any>(d.skills)[0].levels.or = 9 }, 'skills'],
    ['日付が文字列', (d) => { d.drafts['2027-02'].updatedAt = '昨日' }, 'drafts.2027-02.updatedAt'],
    ['月の形式が違う', (d) => { d.schedules['2027-13'] = d.schedules['2027-02'] }, 'schedules.2027-13'],
    ['版のIDと中身が違う', (d) => { d.versions['2027-02_002'] = d.versions['2027-02_001'] }, 'versions.2027-02_002'],
    ['希望のIDと中身が違う', (d) => { Object.values<any>(d.requests)[0].staffId = 'other' }, 'requests'],
    ['Firestoreで使えないID', (d) => { d.staff.__x__ = { name: 'A', order: 0, active: true } }, 'staff.__x__'],
    ['IDに区切り文字', (d) => { d.staff['a/b'] = { name: 'A', order: 0, active: true } }, 'staff.a/b'],
    ['氏名がない', (d) => { d.staff.x = { order: 0, active: true } }, 'staff.x.name'],
    ['一覧が配列', (d) => { d.staff = [] }, 'staff'],
  ])('壊れた内容を、場所を示して断る: %s', async (_, change, at) => {
    expect(await edited(change)).toThrow(at)
  })
  it('版の管理を始める前のファイルも読める', async () => {
    const read = await edited((d) => { delete d.versions; delete d.schedules['2027-02'].version; delete d.schedules['2027-02'].changes })
    expect(read().versions).toEqual({})
  })
  it('知らない項目は取り除く', async () => {
    const read = await edited((d) => { d.staff.x = { name: 'A', order: 0, active: true, admin: true }; d.members = { me: {} } })
    expect(read().staff.x).toEqual({ name: 'A', order: 0, active: true })
    expect(read()).not.toHaveProperty('members')
  })
})
