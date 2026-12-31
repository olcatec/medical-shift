# 貢献ガイド

不具合の報告、改善の提案、コードの変更を歓迎します。

## 報告と提案
GitHubのIssueに書いてください。**実在する職員の氏名、シフト、施設の情報は載せないでください。** 画面の例は、`/demo` のデモで再現したものを使ってください。
脆弱性は公開のIssueに書かず、[SECURITY.md](SECURITY.md) の方法で知らせてください。

## 扱う範囲
シフト作成に絞っています。有休残日数、勤怠、給与計算、労基法の適合判定、患者情報は扱いません。詳しくは[開発プラン](docs/plan.md)を見てください。
大きな変更は、作り始める前にIssueで相談してください。

## コードの変更
準備とテストの方法は [README](README.md#開発) にあります。Pull Requestの前に、次を通してください。

```sh
npm run typecheck
npm test
npm run test:emulator
npm run test:electron   # Electronや保存処理に関わる場合
```

- `firestore.rules` を変えるときは、許可される操作と**拒否される操作**の両方を `tests/emulator/rules.test.ts` に加えます。
- 自動作成の条件を変えるときは、`src/solver/model.ts`（作成）と `src/domain/check.ts`（検算）の両方を直します。誤りを見つけられるよう、検算はソルバーのコードを使いません。
  `node scripts/bench.ts standard 1` などで、作成時間が大きく伸びていないかも確かめてください。
- 保存処理は、Firebase版とPC版の両方で動く必要があります。共通のテストは `tests/storeContract.ts` です。
- `package.json` の `overrides` は、`firebase-tools` と `electron-builder` が使う部品の脆弱性を直すためのものです。どちらかを更新したら、1つずつ外して `npm audit` が0件のままなら消してください。

## ライセンス
提供された変更は、このリポジトリと同じ [AGPL-3.0](LICENSE) で公開されます。
