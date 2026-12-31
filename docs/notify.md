# 通知

シフトの公開などを、スタッフの端末とチャットに知らせます。Web版だけの機能で、PC版にはありません。

| いつ | だれに |
|---|---|
| シフトを公開したとき（公開のときに選ぶ） | 最初は表に載っている全員。2回目からは、予定が変わった人だけ |
| 希望の募集を始めたとき（始めるときに選ぶ） | スタッフ全員 |
| 希望の締切の前日の10時（自動） | まだ出していない人 |

チャットには、同じ内容を1件だけ投稿します。

**氏名、希望の中身、公開のときのメモは送りません。** 端末への通知は、Googleの配信サービス（Firebase Cloud Messaging）と、ブラウザの会社（Apple、Google、Mozilla、Microsoft）を通ります。待ち受け画面に出るため、「2027年2月のあなたの予定が2日変わりました」のような文だけにしています。

## 端末で受け取る（スタッフ）
1. アプリを開き、ホームの「通知を受け取る」を押します。
2. ブラウザの確認で「許可」を選びます。

- **iPhone、iPad**: 先に、Safariの共有ボタンから「ホーム画面に追加」を選び、追加したアイコンから開いてください。ブラウザのままでは受け取れません。
- 端末ごとに設定します。ログアウトすると、その端末には届かなくなります。
- ホームに「アプリとしてこの端末に追加」が出る場合は、押すとアプリのように開けます。

## チャットに投稿する（管理者）
投稿用のURLを作り、「設定」→「通知」の画面の「チャットへの投稿」に貼り付けます。5つまで登録できます。「試しに投稿する」で確かめてください。

**このURLを知っている人は、誰でも投稿できます。** 人に見せないでください。漏れたときは、各サービスで作り直します。

- **Slack**: [アプリの管理画面](https://api.slack.com/apps)でアプリを作り、「Incoming Webhooks」を有効にして「Add New Webhook to Workspace」で投稿先を選びます。`https://hooks.slack.com/services/` で始まるURLを使います。
- **Google Chat**: ブラウザで投稿先のスペースを開き、スペース名の横のメニューの「アプリと統合」から、Webhookを追加します。会社や団体のGoogle Workspaceが必要です。個人のアカウントでは使えません。
- **Microsoft Teams**: 「ワークフロー」で、Webhookを受け取ってチャネルに投稿するひな形（Send webhook alerts to a channel）を選びます。作成後に表示されるURLを使います。呼び出せる人を限るひな形では投稿できないので、誰でも呼び出せるものを選んでください。以前の「受信Webhook」コネクタは終了しています。

---

## 自分のFirebaseで有効にする
**従量課金プラン（Blaze）が必要です。** 送信をCloud Functionsで行うためです。無料枠がありますが、クレジットカードの登録が必要で、超えた分は請求されます。[料金](https://firebase.google.com/pricing)を確かめ、予算の通知を設定してください。

1. Firebaseコンソールで、プランをBlazeに変えます。
2. ウェブアプリを登録し、表示された `App ID`（`1:…:web:…`）を控えます。登録済みなら、`apps:list WEB` で調べられます。
   ```sh
   npx firebase apps:create WEB medical-shift --project my-hospital-shift
   ```
3. Firebaseコンソールの「プロジェクトの設定」→「Cloud Messaging」→「ウェブプッシュ証明書」で鍵ペアを作り、表示された鍵（87文字）を控えます。
4. `config.local.json` に書きます。ほかの設定がある場合は、項目を加えます。どちらも公開してよい値です。
   ```json
   { "notify": { "appId": "1:123456789012:web:abcdef", "vapidKey": "B…" } }
   ```
5. 反映します。初めての反映は、権限が行き渡るまで失敗することがあります。その場合は、数分後にやり直してください。
   ```sh
   npm run deploy
   ```
6. 送信する権限を付けます。[Cloud Shell](https://shell.cloud.google.com/)で、`PROJECT` を自分のプロジェクトIDに変えて実行します。
   ```sh
   PROJECT=my-hospital-shift
   SA="$(gcloud projects describe $PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
   for ROLE in roles/datastore.user roles/firebasecloudmessaging.admin; do
     gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=$ROLE --condition=None
   done
   ```
7. アプリの「設定」→「通知」の画面で「試しに投稿する」を押し、「送った記録」を確かめます。

独自ドメインで公開している場合は、`functions/.env` に `APP_ORIGIN=https://shift.example.jp` のように書いて反映し直します。通知から開くURLに使います。

やめるときは、`notify` を消して `npm run deploy` を実行し、`npx firebase functions:delete notify notifyDeadline --region asia-northeast1` で関数を消します。
