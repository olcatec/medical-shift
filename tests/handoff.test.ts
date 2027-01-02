import { describe, expect, it } from 'vitest'
import { endReason, parsePending, safePath, tokenFrom } from '../src/app/handoff.ts'

describe('別のサイトでのログインの受け取り', () => {
  it('戻る場所は、サイトの中だけ', () => {
    expect(safePath('/join/a/b?x=1')).toBe('/join/a/b?x=1')
    for (const bad of ['//evil.example', '/\\evil.example', '/a\\b', 'https://evil.example', 'javascript:alert(1)', '/a\nb', '/auth/callback/', '', null, undefined, 1]) expect(safePath(bad)).toBe('/')
  })
  it('このブラウザで始めたログインの合鍵だけを受け取る', () => {
    const pending = parsePending(JSON.stringify({ state: 's1', back: '/shifts' }))
    expect(pending).toEqual({ state: 's1', back: '/shifts' })
    expect(tokenFrom('#token=t&state=s1', pending)).toBe('t')
    expect(tokenFrom('#token=t&state=s2', pending)).toBeNull()
    expect(tokenFrom('#token=t&state=s1', null)).toBeNull()
    expect(tokenFrom('#token=t', pending)).toBeNull()
    expect(tokenFrom('#state=s1', pending)).toBeNull()
    for (const bad of [null, '', '{', 'null', '{}', '{"state":""}', '{"state":1}']) expect(parsePending(bad)).toBeNull()
  })
  it('受け渡しを通っていないログインと、30日を過ぎたログインを外す', () => {
    const now = Date.UTC(2027, 0, 31), at = now / 1000
    expect(endReason({ sl: 'shift', auth_time: at }, 'shift', now)).toBeNull()
    expect(endReason({ sl: 'shift', auth_time: String(at - 29 * 86400) }, 'shift', now)).toBeNull()
    expect(endReason({ sl: 'shift', auth_time: at - 31 * 86400 }, 'shift', now)).toBe('expired')
    expect(endReason({ sl: 'ce', auth_time: at }, 'shift', now)).toBe('other')
    expect(endReason({ auth_time: at }, 'shift', now)).toBe('other')
    // 時刻を読めないときに外すと、入り直しても外れ続ける
    expect(endReason({ sl: 'shift' }, 'shift', now)).toBeNull()
  })
})
