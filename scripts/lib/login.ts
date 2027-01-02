import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
export const CLI = require.resolve('firebase-tools/lib/bin/firebase.js')
export const currentAccount = (): { user?: { email?: string }; tokens?: object } | undefined => require('firebase-tools/lib/auth').getGlobalDefaultAccount()

/** firebase-tools のログイン情報から、アクセストークンを得る。ログインしていなければ失敗する */
export async function accessToken(): Promise<string> {
  const { requireAuth } = require('firebase-tools/lib/requireAuth')
  const { getAccessToken } = require('firebase-tools/lib/apiv2')
  const account = currentAccount()
  await requireAuth({ user: account?.user, tokens: account?.tokens })
  return getAccessToken()
}
