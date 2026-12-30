import { deleteApp, initializeApp, type FirebaseOptions } from 'firebase/app'
import { connectAuthEmulator, inMemoryPersistence, initializeAuth, signInWithCustomToken } from 'firebase/auth'
import type { Auth } from 'firebase-admin/auth'
import { connectFirestoreEmulator, getFirestore, terminate } from 'firebase/firestore'

/** カスタムトークンでログインすると、消したアカウントが作り直されてしまうため、先に確かめる */
export const isActive = (auth: Auth, uid: string) => auth.getUser(uid).then((u) => !u.disabled, (e) => {
  if (e?.code === 'auth/user-not-found') return false
  throw e
})

let count = 0
/** 本人としてログインした状態のFirestoreを開く。管理者用の権限は使わないため、権限ルールがそのまま働く */
export async function openAs(config: FirebaseOptions, customToken: string, emulator?: { auth: string; firestore: string }) {
  const app = initializeApp(config, `user-${++count}`)
  const db = getFirestore(app)
  const close = async () => { await terminate(db); await deleteApp(app) }
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence })
    if (emulator) {
      connectAuthEmulator(auth, `http://${emulator.auth}`, { disableWarnings: true })
      const [host, port] = emulator.firestore.split(':')
      connectFirestoreEmulator(db, host!, Number(port))
    }
    await signInWithCustomToken(auth, customToken)
    return { db, close }
  } catch (e) {
    await close()
    throw e
  }
}
