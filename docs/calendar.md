# カレンダーへの登録

自分の予定を、GoogleカレンダーやiPhoneのカレンダーに入れます。「公開シフト」の「カレンダーに入れる」から使います。勤務の時刻は扱っていないので、すべて終日の予定になります。休みだけの日は入れません。

| 方法 | 変更の反映 | 使える環境 |
|---|---|---|
| 1か月分をファイル（.ics）に保存して取り込む | されない。変わったら入れ直す | すべて |
| 日付を押して、1日ずつGoogleカレンダーに追加する | されない | Web版 |
| 登録用のURLを一度だけ登録する | される | 下の設定をしたWeb版 |

## 登録用のURL
シフトの公開、変更、取り消しが、あとからカレンダーに反映されます。先々月から3か月先までの、公開されたシフトが入ります。

- 反映の時期は、カレンダーのサービスが決めます。1日ほどかかることもあります。直前の変更は、アプリで確かめてください。
- **URLを知っている人は、誰でもその人の予定を見られます。** 人に送らないでください。漏れたときは「URLを作り直す」を押すと、前のURLは使えなくなります。
- URLから見えるのは、日付、部門名、当直と待機だけです。ほかの人の氏名、希望、公開のときのメモは含みません。
- カレンダーのサービス（GoogleやAppleなど）に、予定の内容が渡ります。施設の規程で外部のサービスに予定を入れられない場合は、この設定を有効にしないでください。
- メンバーから外した人のURLは、空のカレンダーになります。

---

## 自分のFirebaseで有効にする
**従量課金プラン（Blaze）が必要です。** カレンダーのサービスに応えるために、Cloud Functionsを使うためです。無料枠がありますが、クレジットカードの登録が必要で、超えた分は請求されます。[料金](https://firebase.google.com/pricing)を確かめ、予算の通知を設定してください。

1. Firebaseコンソールで、プランをBlazeに変えます。
2. `config.local.json` に書きます。ほかの設定がある場合は、項目を加えます。
   ```json
   { "calendar": true }
   ```
3. 反映します。初めての反映は、権限が行き渡るまで失敗することがあります。その場合は、数分後にやり直してください。
   ```sh
   npm run deploy
   ```
4. データを読む権限を付けます。[通知](notify.md)か[AIとの接続](ai.md)の準備で付けていれば、不要です。[Cloud Shell](https://shell.cloud.google.com/)で、`PROJECT` を自分のプロジェクトIDに変えて実行します。
   ```sh
   PROJECT=my-hospital-shift
   SA="$(gcloud projects describe $PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
   gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/datastore.user --condition=None
   ```
5. 「公開シフト」の「カレンダーに入れる」で「登録用のURLを作る」を押し、表示されたURLをブラウザで開いて、ファイルが保存されることを確かめます。

やめるときは、`calendar` を消して `npm run deploy` を実行し、`npx firebase functions:delete calendar --region asia-northeast1` で関数を消します。
