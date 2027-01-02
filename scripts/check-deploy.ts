// firebase deploy の前に必ず動く確認（firebase.json の predeploy）。
// 別のアプリが使っているプロジェクトに、権限ルールや画面を上書きしない
import { inspect } from './lib/bootstrap.ts'
import { accessToken } from './lib/login.ts'

const projectId = process.env.GCLOUD_PROJECT
try {
  if (!projectId) throw new Error('反映先のプロジェクトが分かりません')
  if (await inspect({ projectId, token: await accessToken() }) === 'foreign') {
    throw new Error(`プロジェクト ${projectId} は、別のアプリも使っています。上書きを防ぐため中断しました。docs/shared-project.md を見てください`)
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 2 // Windowsでは、1だと firebase-tools が関係のないエラーも表示する
}
