import { expect, it } from 'vitest'
import { CONTACT_KINDS, contactDocument, EMAIL, LIMITS } from '../src/app/contact.ts'

it('問い合わせは、相手のアプリが受け付ける形と長さに収まる', () => {
  for (const kind of CONTACT_KINDS) {
    const made = contactDocument({ kind, facility: 'あ'.repeat(LIMITS.facility), name: 'い'.repeat(LIMITS.name), email: 'a@b.jp', message: 'う'.repeat(LIMITS.message) })
    expect(Object.keys(made).sort()).toEqual(['category', 'email', 'message', 'name', 'status'])
    expect(made.message.length).toBeLessThanOrEqual(2000)
    expect(made.message).toContain(kind)
  }
  expect(contactDocument({ kind: '使い方', facility: '', name: 'x', email: 'a@b.jp', message: '本文' }).message).toBe('【シフト作成】使い方\n施設名: 記入なし\n\n本文')
  const email = new RegExp(`^(?:${EMAIL})$`, 'v')
  expect(['a@b.jp', 'taro.@docomo.ne.jp'].every((v) => email.test(v))).toBe(true)
  expect(['a@b', 'a b@c.jp', '@b.jp'].some((v) => email.test(v))).toBe(false)
})
