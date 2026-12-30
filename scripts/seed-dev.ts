// 起動中のエミュレータに、病院と「最初の管理者」の招待を用意する。使い方: npm run seed -- [メールアドレス]
export {}

const email = process.argv[2] ?? 'owner@example.com'
const docs = 'http://127.0.0.1:8080/v1/projects/demo-medical-shift/databases/(default)/documents'
const put = async (path: string, fields: object) => {
  const res = await fetch(`${docs}/${path}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
  })
  if (!res.ok) throw new Error(await res.text())
}
await put('facilities/dev', { name: { stringValue: '開発用病院' }, suspended: { booleanValue: false } })
await put('ownerInvites/dev', { email: { stringValue: email }, facilityName: { stringValue: '開発用病院' } })
console.log(`${email} で新規登録し、エミュレータの画面に出る確認用リンクを開いてください`)
