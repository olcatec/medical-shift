/** お知らせを投稿するチャット。画面とサーバーで共通 */
export type HookKind = 'slack' | 'google' | 'teams'
export const HOOK_LABEL: Record<HookKind, string> = { slack: 'Slack', google: 'Google Chat', teams: 'Microsoft Teams' }
export interface Hook { id: string; url: string }
export const MAX_HOOKS = 5

/**
 * 投稿先のURLから種類を見分ける。決まった相手のURLでなければ null。
 * サーバーがこのURLへ接続するため、施設の内部など、ほかの場所を指定できないようにする
 */
export function hookKind(text: string): HookKind | null {
  let url: URL
  try { url = new URL(text) } catch { return null }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const { hostname: host, pathname: path } = url
  if (host === 'hooks.slack.com' && path.startsWith('/services/')) return 'slack'
  if (host === 'chat.googleapis.com' && path.startsWith('/v1/spaces/')) return 'google'
  if (host.endsWith('.logic.azure.com') || host.endsWith('.api.powerplatform.com')) return 'teams'
  return null
}

/** 投稿の中身。text に、Slackなどで特別な意味を持つ < > & を入れないこと */
export function hookBody(kind: HookKind, text: string, url: string): object {
  if (kind !== 'teams') return { text: `${text}\n${url}` }
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
    body: [{ type: 'TextBlock', text, wrap: true }],
    actions: [{ type: 'Action.OpenUrl', title: '開く', url }] } }] }
}
