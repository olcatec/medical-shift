import { describe, expect, it } from 'vitest'
import { addMonths, dayKind, daysOfMonth, holidaysOf } from '../src/domain/calendar.ts'
import { toggleRequest, pairId, toggleNoNight } from '../src/domain/requests.ts'
import { applyPreset, defaultSettings, pathOf, stepAfter, withSections, type Settings } from '../src/domain/setup.ts'

describe('祝日', () => {
  it('2026年と2027年の祝日・振替休日・国民の休日が一致する', () => {
    expect([...holidaysOf(2026).keys()].sort()).toEqual([
      '2026-01-01', '2026-01-12', '2026-02-11', '2026-02-23', '2026-03-20', '2026-04-29', '2026-05-03', '2026-05-04',
      '2026-05-05', '2026-05-06', '2026-07-20', '2026-08-11', '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12',
      '2026-11-03', '2026-11-23'])
    expect([...holidaysOf(2027).keys()].sort()).toEqual([
      '2027-01-01', '2027-01-11', '2027-02-11', '2027-02-23', '2027-03-21', '2027-03-22', '2027-04-29', '2027-05-03',
      '2027-05-04', '2027-05-05', '2027-07-19', '2027-08-11', '2027-09-20', '2027-09-23', '2027-10-11', '2027-11-03',
      '2027-11-23'])
  })
  it('日の種類と月の日数', () => {
    expect(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(dayKind)).toEqual(['holiday', 'saturday', 'sunday', 'weekday'])
    expect(daysOfMonth('2028-02')).toHaveLength(29)
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
  })
})

describe('初期設定の流れ', () => {
  const answer = (s: Settings, step: Parameters<typeof stepAfter>[1]) => ({ ...s, setupStep: stepAfter(s, step) })

  it('順に進み、最後に完了する', () => {
    let s = applyPreset(defaultSettings(), 'general')
    const seen = []
    while (s.setupStep) { seen.push(s.setupStep); s = answer(s, s.setupStep) }
    expect(seen).toEqual(pathOf(s))
    expect(seen).toContain('nightGap')
  })
  it('当直がなければ、当直の質問を省く', () => {
    const s = applyPreset(defaultSettings(), 'clinic')
    expect(stepAfter({ ...s, setupStep: 'night' }, 'night')).toBe('onCall')
  })
  it('前の答えを直したら元の質問へ戻り、影響が続くものは順にたどり直す', () => {
    const s = { ...applyPreset(defaultSettings(), 'general'), setupStep: 'staff' as const }
    expect(stepAfter(s, 'saturday')).toBe('staff')
    expect(stepAfter(s, 'sections')).toBe('weekday')
    expect(stepAfter({ ...s, setupStep: null }, 'saturday')).toBeNull()
    expect(stepAfter({ ...s, setupStep: null }, 'night')).toBe('nightDay')
  })
  it('部門を消すと、当直の条件からも消える', () => {
    const s = applyPreset(defaultSettings(), 'general')
    s.night.skills = [{ sectionId: 'icu', minLevel: 2, count: 1 }, { sectionId: 'cath', minLevel: 2, count: 1 }]
    expect(withSections(s, s.sections.filter((k) => k.id !== 'icu')).night.skills.map((r) => r.sectionId)).toEqual(['cath'])
  })
})

describe('希望と相性', () => {
  it('選んだ種類を付け、同じ種類をもう一度押すと消える', () => {
    expect(toggleRequest({ 1: 'off' }, 3, 'offWish')).toEqual({ 1: 'off', 3: 'offWish' })
    expect(toggleRequest({ 3: 'offWish' }, 3, 'off')).toEqual({ 3: 'off' })
    expect(toggleRequest({ 1: 'off', 3: 'off' }, 3, 'off')).toEqual({ 1: 'off' })
  })
  it('空いている日をまとめて免除にし、もう一度押すと免除だけを外す', () => {
    const all = toggleNoNight({ 2: 'off' }, 3)
    expect(all).toEqual({ 1: 'noNight', 2: 'off', 3: 'noNight' })
    expect(toggleNoNight(all, 3)).toEqual({ 2: 'off' })
  })
  it('相性の組は向きを区別しない', () => expect(pairId('b', 'a')).toBe(pairId('a', 'b')))
})
