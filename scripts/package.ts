// PC版のインストーラーを作る。使い方: npm run package（docs/desktop.md を参照）
// 環境変数 UPDATE_URL と UPDATE_PUBLIC_KEY を両方指定した場合だけ、遠隔更新を受け取る版になる
import { build, Platform } from 'electron-builder'
import { isSafeUrl } from '../electron/updater.js'

const { UPDATE_URL: url = '', UPDATE_PUBLIC_KEY: publicKey = '', PACKAGE_VERSION: version, PACKAGE_DIR: output = 'release', PACKAGE_COMPRESSION: compression = 'normal' } = process.env
if (!url !== !publicKey) throw new Error('UPDATE_URL と UPDATE_PUBLIC_KEY は、両方指定してください')
if (url && !isSafeUrl(url)) throw new Error('UPDATE_URL は https:// で始めてください')

const files = await build({
  targets: Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? 'dir' : 'nsis'),
  publish: 'never',
  config: {
    appId: 'jp.olcatec.medical-shift',
    productName: 'medical-shift', // データの保存先のフォルダ名になるため、変えない
    directories: { output },
    compression: compression as 'store' | 'normal',
    // 画面のライブラリは dist にまとめてあり、本体は外部のライブラリを使わない
    files: ['dist/**', '!dist/assets/lp-*', 'dist-mcp/**', 'electron/**', 'package.json', 'LICENSE', '!node_modules/**'],
    extraMetadata: { update: url ? { url, publicKey } : {}, ...(version ? { version } : {}) },
    electronLanguages: ['ja', 'en-US'],
    npmRebuild: false,
    // インストールした本体を、別のプログラムの実行に悪用されないようにする
    electronFuses: {
      runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true,
    },
    win: { icon: 'build/icon.png' },
    // 管理者権限なしで、使う人のフォルダに入れる。アンインストールしてもデータは残す
    nsis: {
      oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, differentialPackage: false,
      shortcutName: 'シフト作成', artifactName: 'medical-shift-setup-${version}.${ext}', installerLanguages: ['ja_JP'], language: '1041',
    },
  },
})
console.log(files.filter((f) => f.endsWith('.exe')).join('\n'))
