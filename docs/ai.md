# AIとの接続（MCP）

Claudeなど、[MCP](https://modelcontextprotocol.io/)に対応したAIから、シフトを尋ねたり、希望を出したり、下書きを作ったりできます。
初めは使えない状態です。施設が許可した場合だけ使えます。

> 公式のMCPクライアントを使った自動テストで動作を確かめています。各AIサービスとの実際の接続は、まだ確かめていません。

## AIにできること
| | スタッフ | 管理者・シフト作成者（PC版を含む） |
|---|---|---|
| 公開されたシフトを見る | ○ | ○ |
| 自分の希望を見る、出す | ○ | ○（PC版を除く） |
| スタッフの一覧、習熟度、全員の希望を見る | × | ○ |
| 希望を代わりに入れる | × | ○ |
| 下書きを自動で作る、直す、違反を確かめる | × | ○ |
| 公開、削除、設定や権限の変更 | × | × |

クラウド版のAIは、接続した本人としてデータを読み書きします。画面で見られないものは、AIからも見られません。公開は、必ず人が画面で確かめて行います。

## 許可する前に
- AIに尋ねた内容に応じて、**氏名、シフト、希望、習熟度などが、そのAIサービスへ送られます。** 相性の設定は送りませんが、下書きの違反の説明から分かることがあります。
- 送った内容の保存期間や学習への利用は、AIサービスと契約によって違います。施設の規程に合うかを確かめてください。
- スタッフが個人で契約しているAIからも接続できます。認めるAIや使い方を、先に決めておくことを勧めます。
- AIは間違えることがあります。下書きは画面で確かめてください。

## PC版でつなぐ
1. 「設定」→「AIとの接続」を開き、「このPCのAIからの接続を許可する」を選びます。
2. Claude Desktopでは、「接続用のファイルを保存」で保存したファイルを、「設定」→「拡張機能」に入れます。ほかのAIでは、画面に表示される内容をMCPサーバーの設定に加えます。

同じPCで動くAIだけがつながります。アプリを開いている間だけ使えます。接続のための通信をPCの外から受けることはありませんが、AI自体は、受け取った内容をAIサービスへ送ります。

## クラウド版でつなぐ
**管理者**: 「設定」→「AIとの接続」で「この病院のメンバー全員に、AIとの接続を許可する」を選びます。許可を外すと、すぐに全員が使えなくなります。

**各メンバー（スタッフも同じ）**:
1. AIの設定でカスタムコネクタ（MCPサーバー）の追加を選び、「AIとの接続」に表示されるURLを入れます。
2. 開いた画面でログインし、「許可する」を押します。

つないだAIは、同じ画面に一覧で出ます。「取り消す」を押すと、すぐに使えなくなります。90日間使わなかった接続も切れます。

---

## 自分のFirebaseで有効にする
自分のFirebaseに導入した場合は、先に次の準備が要ります。準備をしなければ、画面に「AIとの接続」は出ません。

**従量課金プラン（Blaze）が必要です。** 接続口をCloud Functionsで動かすためです。無料枠がありますが、クレジットカードの登録が必要で、超えた分は請求されます。[料金](https://firebase.google.com/pricing)を確かめ、予算の通知を設定してください。

1. Firebaseコンソールで、プランをBlazeに変えます。
2. `config.local.json` に次を書きます。ほかの設定がある場合は、項目を加えます。
   ```json
   { "mcp": true }
   ```
3. 反映します。
   ```sh
   npm run deploy
   ```
4. 接続口に、本人としてログインするための権限を付けます。[Cloud Shell](https://shell.cloud.google.com/)で、`PROJECT` を自分のプロジェクトIDに変えて実行します。
   ```sh
   PROJECT=my-hospital-shift
   SA="$(gcloud projects describe $PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
   for ROLE in roles/datastore.user roles/firebaseauth.viewer; do
     gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=$ROLE --condition=None
   done
   gcloud iam service-accounts add-iam-policy-binding $SA --project=$PROJECT --member="serviceAccount:$SA" --role=roles/iam.serviceAccountTokenCreator
   ```
   この権限があると、接続口はどのメンバーとしてもログインできます。同じプロジェクトで、ほかのプログラムを動かさないでください。
5. アプリを開き、上の「クラウド版でつなぐ」の手順に進みます。

やめるときは、`"mcp": true` を消して `npm run deploy` を実行し、`npx firebase functions:delete mcp --region asia-northeast1` で接続口を消します。

### 設定
必要な場合だけ、`functions/.env` に書いて反映し直します。

| 項目 | 内容 |
|---|---|
| `MCP_CLIENT_HOSTS` | 接続を認めるAIサービス。初期値は `claude.ai,claude.com,chatgpt.com,openai.com`（それぞれのサブドメインを含む） |
| `APP_ORIGIN` | 独自ドメインで公開している場合の、アプリのURL（例: `https://shift.example.jp`） |

### 仕組み
- ツールの定義と処理は `src/mcp/tools.ts` にあり、PC版とクラウド版で同じものを使います。
- MCPの仕様は、2026-07-28版と、それまでのinitializeを使う版の両方に対応します。
- クラウド版の認可はOAuth 2.1（PKCE）です。相手の確認には、相手が公開しているクライアント情報（Client ID Metadata Document）を使います。動的クライアント登録には対応しません。
- 接続用の値は、ハッシュだけを保存します。1時間で切れ、更新のたびに変わります。古い値が使われたら、盗まれたものとみなして接続を取り消します。
- PC版は、AIが `medical-shift.exe --mcp` を起動し、それが開いているアプリへ頼みます。
