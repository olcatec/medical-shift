import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'

const useEmulator = import.meta.env.DEV || import.meta.env.VITE_USE_EMULATOR === '1'

/**
 * 接続先はビルドに埋め込まず、Firebase Hosting が配信する設定から読む。
 * 同じビルドを、どの施設のFirebaseにもそのまま置ける。
 */
export async function connectFirebase(): Promise<{ auth: Auth; db: Firestore }> {
  if (useEmulator) {
    const app = initializeApp({ projectId: 'demo-medical-shift', apiKey: 'demo' })
    const auth = getAuth(app), db = getFirestore(app)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
    return { auth, db }
  }
  const res = await fetch('/__/firebase/init.json')
  if (!res.ok) throw new Error('Firebaseの設定を読み込めません')
  const app = initializeApp(await res.json())
  return { auth: getAuth(app), db: getFirestore(app) }
}
