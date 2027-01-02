// 別のサイトでのログインを受け取る（docs/shared-project.md）。
// 相手のサイトが、ログイン済みの人の合鍵（Firebaseのカスタムトークン）を作り、/auth/callback/ の # の後ろに載せて戻す

export interface Handoff {
  /** 相手のサイトの中継のURL */
  url: string
  /** ログインの呼び名。例: 〇〇ID */
  label: string
  /** 合鍵に付く印（sl）。このアプリ宛ての合鍵で入ったログインかを見分ける */
  mark: string
}
export interface Pending { state: string; back: string }

const KEY = 'login-pending'
/** ログインを残す長さ。過ぎたら受け取り直してもらう */
const MAX_AGE = 30 * 24 * 60 * 60

/** ログインのあとに戻る、サイト内の場所。ほかのサイトへは移らない */
export function safePath(path: unknown): string {
  if (typeof path !== 'string' || !/^\/(?![/\\])/.test(path) || /[\\\u0000-\u001f\u007f]/.test(path) || path.startsWith('/auth/')) return '/'
  return path
}

export function parsePending(text: string | null): Pending | null {
  try {
    const v = JSON.parse(text ?? '')
    return typeof v?.state === 'string' && v.state ? { state: v.state, back: safePath(v.back) } : null
  } catch {
    return null
  }
}
/** このブラウザで始めたログインのときだけ、合鍵を返す。他人のアカウントで知らぬ間にログインさせる攻撃を防ぐ */
export function tokenFrom(hash: string, pending: Pending | null): string | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''))
  return pending && q.get('state') === pending.state ? q.get('token') || null : null
}

/**
 * ログアウトさせる理由。残してよければ null。
 * ログインの状態は公開先ごとに残るため、受け渡しを通っていないログインがあれば外す
 */
export function endReason(claims: Record<string, unknown>, mark: string, now: number): 'other' | 'expired' | null {
  if (claims.sl !== mark) return 'other'
  const at = Number(claims.auth_time)
  return at > 0 && now / 1000 - at > MAX_AGE ? 'expired' : null
}

export function beginLogin(handoff: Handoff, back: string) {
  const state = crypto.randomUUID()
  sessionStorage.setItem(KEY, JSON.stringify({ state, back: safePath(back) } satisfies Pending))
  location.replace(`${handoff.url}?${new URLSearchParams({ return: `${location.origin}/auth/callback/`, state })}`)
}
/** 受け取った合鍵と戻る場所。どちらも1回しか使えないよう、読んだら消す */
export function receive(): { token: string | null; back: string } {
  const pending = parsePending(sessionStorage.getItem(KEY)), token = tokenFrom(location.hash, pending)
  sessionStorage.removeItem(KEY)
  history.replaceState(history.state, '', location.pathname)
  return { token, back: pending?.back ?? '/' }
}
