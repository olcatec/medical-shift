// 問い合わせ。同じプロジェクトの別のアプリ（会員サイトなど）が持つ、既定のデータベースの contacts に書く（docs/shared-project.md）。
// 運営への通知と、送った人への控えのメールは、相手のアプリの関数が送る
import { getApp } from 'firebase/app'
import { collection, doc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { openDatabase } from './firebase.ts'

export const CONTACT_KINDS = ['導入の相談', '使い方', '不具合', 'その他'] as const
export interface ContactForm { kind: typeof CONTACT_KINDS[number]; facility: string; name: string; email: string; message: string }
/** 相手の上限は、名前100文字、本文2000文字。本文の前に書き足す分を残す */
export const LIMITS = { facility: 100, name: 100, email: 254, message: 1800 }
export const EMAIL = '[^@\\s]+@[^@\\s]+\\.[^@\\s]+'

/** 相手の権限ルールが受け付ける形。項目を増やすと断られるため、種類と施設名は本文に書く */
export const contactDocument = (f: ContactForm) => ({
  name: f.name, email: f.email, category: 'その他', status: 'pending',
  message: `【シフト作成】${f.kind}\n施設名: ${f.facility || '記入なし'}\n\n${f.message}`,
})

/** 通信が切れているのに「送った」と見せないため、トランザクションで書く */
export async function sendContact(f: ContactForm) {
  const db = openDatabase(getApp())
  await runTransaction(db, async (t) => { t.set(doc(collection(db, 'contacts')), { ...contactDocument(f), createdAt: serverTimestamp() }) })
}
