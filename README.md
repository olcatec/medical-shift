# medical-shift

シフトで働く医療従事者向けのシフト作成ツール。最初の対象は臨床工学技士です。

> 開発中です。初期設定から、休暇希望の収集、シフトの自動作成、手直し、公開、印刷まで動きます。実際の施設での検証はまだ行っていません。

- [自分のFirebaseに導入する](docs/self-hosting.md)
- [別のアプリも使うFirebaseプロジェクトに置く](docs/shared-project.md)
- [PC版（Windows）](docs/desktop.md)
- [通知（端末、Slack、Google Chat、Teams）](docs/notify.md)
- [AIとの接続（MCP）](docs/ai.md)
- [開発プラン](docs/plan.md)
- [自動作成の検証結果](docs/spike-solver.md)
- [貢献ガイド](CONTRIBUTING.md) / [脆弱性の報告](SECURITY.md)

## できること
- チャット形式の質問に答える初期設定
- スタッフがスマホから出す、休暇と当直・オンコール免除の希望の収集
- 習熟度、相性、希望、連勤、当直、オンコールを考慮した自動作成
- 表からの手直し。変えたときに増える違反や不足と、入れ替えられる人の表示
- スタッフへの公開と、版の管理（前の版との違い、前の版に戻す、変わった日の表示）
- 公開、変更、締切のお知らせ（スマホなどへの通知、Slack・Google Chat・Teamsへの投稿）
- CSV・印刷・PDF
- [自分の予定をGoogleカレンダーなどに入れる](docs/calendar.md)（ファイルの保存、変更が反映される登録用のURL）
- ClaudeなどのAIからの閲覧、希望の提出、下書きの作成（許可した施設だけ）
- 全データの書き出しと読み込み（バックアップ、Web版とPC版の引っ越し）

ログイン画面の「ログインせずにデモを試す」（`/demo`）で、架空の30名のデータを使って試せます。

## 開発
Node.js 24 と Java 21 以上が必要です。Firebaseのアカウントは不要です。

```sh
npm install
npm run emulators          # 1つ目の端末: 手元で動くFirebase
npm run seed               # 2つ目の端末: 開発用の病院を用意
npm run dev                # http://localhost:5173
npm run electron           # Electron版
```

### テスト
```sh
npm run typecheck
npm test                   # 自動作成・検算・PC版の保存
npm run test:emulator      # 権限ルール・Firestore版の保存・画面の通し操作（EdgeかChromeを使用）
npm run test:electron      # Electron版
npm run build:functions && npm ci --prefix functions && npm run test:function  # Cloud Functions（通知とAIとの接続口）
```

### 構成
| 場所 | 内容 |
|---|---|
| `src/domain` | データの型、シフト案の検算、矛盾の検出 |
| `src/solver` | 自動作成 |
| `src/data` | 保存処理。`store.ts` を Firestore版とPC版が実装する |
| `src/mcp` | AIとの接続。PC版とクラウド版で共通 |
| `src/app` | 画面 |
| `firestore.rules` | 病院間の分離と権限 |
| `electron` | PC版の本体。保存、バックアップ、更新 |
| `functions` | クラウド版の接続口（Cloud Functions）の依存関係。中身は `src/mcp` から作る |
| `scripts/setup.ts` | 導入コマンド |
| `src/app/pages/LandingPage.vue` | 紹介ページ。`config.local.json` に `"landing": {}` を書くと、ログイン前のトップに出る。画像は `scripts/landing-shots.ts` で撮り直す |
| `scripts/package.ts`、`scripts/release.ts` | PC版のインストーラーと、更新の署名 |

## ライセンス
[AGPL-3.0](LICENSE)
