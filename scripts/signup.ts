// 利用者が自分で病院を登録できるようにする、または止める。使い方: npm run signup -- open | close | status（docs/shared-project.md）
import { setSignup, signupOpen } from './lib/bootstrap.ts'
import { accessToken } from './lib/login.ts'
import { readShared } from './lib/shared.ts'

const [action = 'status', ...rest] = process.argv.slice(2)
try {
  if (rest.length || !['open', 'close', 'status'].includes(action)) throw new Error('open、close、status のどれかを指定してください')
  const t = readShared()
  if (!t) throw new Error('deploy.local.json がありません。施設が自分で使う環境では、この機能は要りません')
  const target = { projectId: t.project, database: t.database, token: await accessToken() }
  if (action !== 'status') await setSignup(target, action === 'open')
  console.log(`${t.project} のデータベース ${t.database}: 利用者による病院の登録は、${await signupOpen(target) ? '受け付けています' : '止めています'}。`)
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
