import { getFirestore } from 'firebase-admin/firestore'

/** 使うデータベースと公開先。共有のプロジェクトでは、まとめるときに埋め込む（vite.functions.config.ts） */
export const DATABASE = process.env.APP_DATABASE || '(default)'
export const ORIGIN = process.env.APP_ORIGIN || `https://${process.env.GCLOUD_PROJECT}.web.app`
export const openDatabase = () => getFirestore(DATABASE)
