import { describe, expect, it } from 'vitest'
import { hookBody, hookKind } from '../src/notify/hooks.ts'

describe('チャットの投稿先', () => {
  it.each([
    ['https://hooks.slack.com/services/T0/B0/xyz', 'slack'],
    ['https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t', 'google'],
    ['https://prod-01.japaneast.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=s', 'teams'],
    ['https://default0a.b1.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc', 'teams'],
  ])('%s は %s', (url, kind) => expect(hookKind(url)).toBe(kind))
  it.each([
    '', 'こんにちは', 'http://hooks.slack.com/services/T0/B0/xyz', 'https://hooks.slack.com.evil.example/services/T0', 'https://evil.example/?https://hooks.slack.com/services/',
    'https://hooks.slack.com/api/other', 'https://user@hooks.slack.com/services/T0', 'https://hooks.slack.com:8443/services/T0', 'https://logic.azure.com.evil.example/', 'https://evillogic.azure.com/',
    'https://169.254.169.254/computeMetadata/v1/', 'https://localhost/', 'https://chat.googleapis.com/$discovery/rest',
  ])('決まった相手でないURLは断る: %s', (url) => expect(hookKind(url)).toBeNull())
  it('相手に合わせた形にする', () => {
    expect(hookBody('slack', '公開しました', 'https://a.example/x')).toEqual({ text: '公開しました\nhttps://a.example/x' })
    const card = hookBody('teams', '公開しました', 'https://a.example/x') as { attachments: { content: { body: object[]; actions: { url: string }[] } }[] }
    expect(card.attachments[0]!.content.body).toEqual([{ type: 'TextBlock', text: '公開しました', wrap: true }])
    expect(card.attachments[0]!.content.actions[0]!.url).toBe('https://a.example/x')
  })
})
