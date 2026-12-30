import { FirebaseError } from 'firebase/app'
import { ref } from 'vue'

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'メールアドレスまたはパスワードが違います',
  'auth/email-already-in-use': 'このメールアドレスは登録済みです。ログインしてください',
  'auth/weak-password': 'パスワードが短すぎるか、単純すぎます',
  'auth/invalid-email': 'メールアドレスの形式が正しくありません',
  'auth/too-many-requests': '試行回数が多すぎます。しばらく待ってからやり直してください',
  'auth/account-exists-with-different-credential': 'このメールアドレスは、別のログイン方法で登録されています。以前の方法でログインしてください',
  'auth/popup-blocked': 'ブラウザがログイン画面を止めました。ポップアップを許可してください',
  'auth/network-request-failed': '通信できません。接続を確認してください',
  'permission-denied': 'この操作をする権限がありません',
  unavailable: '通信できません。接続を確認してください',
}
const IGNORED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request']

export function describeError(e: unknown): string {
  if (e instanceof FirebaseError) {
    if (IGNORED.includes(e.code)) return ''
    if (!MESSAGES[e.code]) console.error(e)
    return MESSAGES[e.code] ?? `エラーが発生しました（${e.code}）`
  }
  // PC版の本体から届くエラーには、英語の前置きが付く
  return (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}

export const isChecked = (e: Event) => (e.target as HTMLInputElement).checked
/** 保存に失敗したチェックボックスを、実際の設定に合わせて戻す */
export const resetCheck = (e: Event, value: boolean) => { (e.target as HTMLInputElement).checked = value }

/** 二重送信を防ぎ、失敗を画面に出す */
export function useTask() {
  const busy = ref(false)
  const error = ref('')
  async function run(f: () => Promise<unknown>): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    try {
      await f()
      return true
    } catch (e) {
      error.value = describeError(e)
      return false
    } finally {
      busy.value = false
    }
  }
  return { busy, error, run }
}
