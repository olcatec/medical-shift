// 起動中のエミュレータに、病院と「最初の管理者」の招待を用意する。使い方: npm run seed -- [メールアドレス]
import { ownerLink, registerFacility } from './lib/bootstrap.ts'

const email = process.argv[2] ?? 'owner@example.com'
const owner = await registerFacility({ projectId: 'demo-medical-shift', token: 'owner', host: 'http://127.0.0.1:18180' }, '開発用病院', email)
console.log(`${ownerLink('http://localhost:5173', owner)} を開いてください。${email} で新規登録し、エミュレータの画面に出る確認用リンクを開いてください`)
