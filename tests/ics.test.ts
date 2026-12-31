import { describe, expect, it } from 'vitest'
import { emptyCell } from '../src/domain/build.ts'
import { isMet } from '../src/domain/check.ts'
import { eventsOf, googleUrl, toIcs } from '../src/domain/ics.ts'
import type { Cell } from '../src/domain/types.ts'

const off = emptyCell(), work: Cell = { ...off, sectionId: 'a' }, night: Cell = { ...work, night: true }, after: Cell = { ...off, after: true }, call: Cell = { ...off, onCall: 'a' }
const sections = [{ id: 'a', name: '透析' }]

describe('カレンダーへの書き出し', () => {
  it('休みの日を除き、当直明けと、休みの日の待機は入れる', () => {
    expect(eventsOf('2027-02', [work, night, after, off, call], sections).map((e) => [e.date, e.text])).toEqual([
      ['2027-02-01', '透析'], ['2027-02-02', '透析・当直'], ['2027-02-03', '当直明け'], ['2027-02-05', '待機: 透析']])
  })
  it('終日の予定になり、終わりは翌日。月と年をまたいでも正しい', () => {
    const cells = Array.from({ length: 31 }, (_, i) => (i === 30 ? night : off))
    const text = toIcs({ staffId: 's1', months: [{ events: eventsOf('2026-12', cells, sections), version: 3, updatedAt: new Date('2026-11-20T01:02:03Z') }] })
    expect(text.split('\r\n')).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//medical-shift//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', 'UID:2026-12-31_s1@medical-shift', 'DTSTAMP:20261120T010203Z', 'SEQUENCE:3', 'DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270101',
      'SUMMARY:透析・当直', 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR', ''])
    expect(new URL(googleUrl({ date: '2026-12-31', text: '透析&当直' })).searchParams.get('dates')).toBe('20261231/20270101')
    expect(new URL(googleUrl({ date: '2026-12-31', text: '透析&当直' })).searchParams.get('text')).toBe('透析&当直')
  })
  it('登録用のURLで配るときは、名前と読み直しの間隔を付ける。予定がなくても正しい形にする', () => {
    expect(toIcs({ staffId: 's1', months: [], feed: true }).split('\r\n')).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//medical-shift//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'X-WR-CALNAME:シフト', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', 'END:VCALENDAR', ''])
  })
  it('部門名の記号と改行を逃がし、長い行は75バイト以内に、文字を壊さず区切る', () => {
    const name = `心カテ,手術;室\\A\nEND:VEVENT${'部門𠮷'.repeat(20)}`
    const text = toIcs({ staffId: 's1', months: [{ events: [{ date: '2027-02-01', text: name }], version: 1, updatedAt: new Date(0) }] })
    for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(text.split('\r\n').filter((l) => l === 'END:VEVENT')).toHaveLength(1)
    expect(text.replaceAll('\r\n ', '')).toContain(`SUMMARY:心カテ\\,手術\\;室\\\\A\\nEND:VEVENT${'部門𠮷'.repeat(20)}\r\n`)
  })
})

describe('希望どおりか', () => {
  it('種類ごとに、検算と同じ基準で判定する', () => {
    expect([off, call, after].map((c) => isMet('off', c))).toEqual([true, false, false])
    expect([off, call, work].map((c) => isMet('offWish', c))).toEqual([true, true, false])
    expect([work, off].map((c) => isMet('workWish', c))).toEqual([true, false])
    expect([work, night, call].map((c) => isMet('noNight', c))).toEqual([true, false, false])
  })
})
