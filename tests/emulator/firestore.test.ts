import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { afterAll, describe } from 'vitest'
import { openFirestoreStore } from '../../src/data/firestore.ts'
import { storeContract } from '../storeContract.ts'

const apps: FirebaseApp[] = []
afterAll(() => Promise.all(apps.map((a) => deleteApp(a))))

describe('Firestore版の保存処理', () => {
  storeContract(async () => {
    const app = initializeApp({ projectId: 'demo-store', apiKey: 'demo' }, crypto.randomUUID())
    apps.push(app)
    const db = getFirestore(app)
    // owner はエミュレータ専用で、権限ルールを通さない。ルールは rules.test.ts で確かめる
    connectFirestoreEmulator(db, '127.0.0.1', 18180, { mockUserToken: 'owner' })
    return openFirestoreStore(db, crypto.randomUUID())
  })
})
