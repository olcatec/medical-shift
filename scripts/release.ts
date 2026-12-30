// 遠隔更新の鍵と、署名した更新情報を作る（docs/desktop.md を参照）
//   node scripts/release.ts keygen <秘密鍵の保存先>
//   UPDATE_PRIVATE_KEY=… node scripts/release.ts manifest <インストーラー> <公開URL> <出力先> [更新の説明]
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { readManifest } from '../electron/updater.js'

const publicOf = (privateKey: string) =>
  createPublicKey(createPrivateKey(privateKey)).export({ format: 'der', type: 'spki' }).toString('base64')

export function keygen() {
  const privateKey = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  return { privateKey, publicKey: publicOf(privateKey) }
}
export function manifest(o: { version: string; url: string; installer: Uint8Array; notes?: string; privateKey: string }): string {
  const payload = JSON.stringify({
    app: 'medical-shift', version: o.version, url: o.url, size: o.installer.length,
    sha512: createHash('sha512').update(o.installer).digest('hex'), notes: o.notes ?? '',
  })
  const text = JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), o.privateKey).toString('base64') }, null, 2)
  readManifest(text, publicOf(o.privateKey)) // アプリ側で受け取れる内容かを確かめる
  return text
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'keygen' && rest[0]) {
    if (existsSync(rest[0])) throw new Error('同じ名前のファイルがあります。鍵を失わないよう、中断しました')
    const { privateKey, publicKey } = keygen()
    writeFileSync(rest[0], privateKey, { mode: 0o600, flag: 'wx' })
    console.log(`秘密鍵を ${rest[0]} に保存しました。公開せず、失わないように保管してください。\nUPDATE_PUBLIC_KEY=${publicKey}`)
  } else if (command === 'manifest' && rest.length >= 3) {
    const [installer, url, out, notes] = rest as [string, string, string, string?]
    const version = /-(\d+\.\d+\.\d+)\.exe$/.exec(path.basename(installer))?.[1]
    if (!version) throw new Error('インストーラーの名前から版を読み取れません')
    const privateKey = process.env.UPDATE_PRIVATE_KEY
    if (!privateKey) throw new Error('UPDATE_PRIVATE_KEY を指定してください')
    writeFileSync(out, manifest({ version, url, installer: readFileSync(installer), notes, privateKey }))
    console.log(`${version} の更新情報を ${out} に保存しました`)
  } else {
    throw new Error('使い方は、このファイルの先頭を見てください')
  }
}
