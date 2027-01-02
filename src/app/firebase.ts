import { initializeApp, type FirebaseApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'

const useEmulator = import.meta.env.DEV || import.meta.env.VITE_USE_EMULATOR === '1'

/**
 * 接続先はビルドに埋め込まず、Firebase Hosting が配信する設定から読む。
 * 同じビルドを、どの施設のFirebaseにもそのまま置ける。
 */
export interface AppConfig {
  /** 指定すると、OIDCでのログインボタンを出す。providerId はFirebaseに登録した 'oidc.…' */
  oidc?: { providerId: string; label: string }
  /** 使うデータベース。別のアプリも使うプロジェクトでだけ指定する（docs/shared-project.md） */
  database?: string
  /** AIとの接続を使えるようにするか。反映のしかたも変わる（docs/ai.md） */
  mcp?: boolean
  /** お知らせを使えるようにする。どちらもFirebaseで作る公開の値（docs/notify.md） */
  notify?: { vapidKey: string; appId: string }
  /** シフトの変更が反映される、カレンダー登録用のURLを使えるようにする。反映のしかたも変わる（docs/calendar.md） */
  calendar?: boolean
  /** 改変して公開する場合に、改変後のソースコードの場所を書く（AGPL-3.0の条件） */
  sourceUrl?: string
}

/** 環境ごとの設定。config.local.json を作ると、ビルド時に置き換わる。秘密の値は書かない */
export async function loadConfig(): Promise<AppConfig> {
  const res = await fetch('/config.json')
  if (!res.ok) throw new Error('アプリの設定を読み込めません')
  return res.json()
}

/** 指定がなければ、既定のデータベースを使う */
const databaseOf = (app: FirebaseApp, { database }: AppConfig) => (database ? getFirestore(app, database) : getFirestore(app))

export async function connectFirebase(config: AppConfig): Promise<{ auth: Auth; db: Firestore }> {
  if (useEmulator) {
    const app = initializeApp({ projectId: 'demo-medical-shift', apiKey: 'demo', authDomain: 'demo-medical-shift.firebaseapp.com', appId: '1:1:web:demo', messagingSenderId: '1' })
    const auth = getAuth(app), db = databaseOf(app, config)
    connectAuthEmulator(auth, 'http://127.0.0.1:19199', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 18180)
    return { auth, db }
  }
  const res = await fetch('/__/firebase/init.json')
  if (!res.ok) throw new Error('Firebaseの設定を読み込めません')
  const app = initializeApp({ ...await res.json(), ...(config.notify ? { appId: config.notify.appId } : {}) })
  return { auth: getAuth(app), db: databaseOf(app, config) }
}
