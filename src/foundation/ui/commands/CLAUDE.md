# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K に出す操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置き、判定・表示・⌘K が同じ一覧を読む。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・いまのキー `currentKeysOf`・判定 `matchKeyOf`・`matchDigitOf`・殻の判定 `runCommandKey`・変える `setEntryKeys`・`resetAllKeys`
- `keyCombo.ts`: キーの書き方の読み方・判定 `matchKey`・表示 `keyLabel`・1〜9 の `digitKeys`
- `KeyHint.tsx`: 表示 `useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・変えたキー `useKeyOverrides`
- `storage.ts`: 利用者が変えたキー（項目の id → いまのキーの全部。既定と同じなら消す）
- `useCommandShortcuts.ts`（殻の keydown）・`commandHandler.ts`（部品の操作を run から呼ぶ）

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーを覚える鍵なので、あとで変えない。
- 判定と表示は宣言でなく、いまのキー（変えたキー → 既定）を読む。変えられないキーは変えた値を見ない。部品の判定は日本語入力の変換中のキーに合わない。
- 描く中でキーを読むときは `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す（描く中で保存を直に読まない）。
- 作ったときのキーで受ける仕組み（Monaco の登録）は `subscribeKeyOverrides` で付け直す。
- 1〜9 をまとめて持つ項目は `digits` を付けて `digitKeys` で書く。何番目かは数字のキーの位置で決め（`ctx.digit`・`matchDigitOf`）、修飾キーの組ごとに 1〜9 がそろわない値は読まない。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。押している修飾キーでボタンを光らせるのは `holdsKeyOf`。
