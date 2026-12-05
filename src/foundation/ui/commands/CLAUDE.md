# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K に出す操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置き、判定・表示・⌘K が同じ一覧を読む。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・効く場所 `whereOf`（⌘K の操作は `EVERYWHERE`）・変えられるか `isChangeable`・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・判定 `matchKeyOf`・`matchDigitOf`・殻の判定 `runCommandKey`・変える `setEntryKeys`・`resetAllKeys`
- `keyCombo.ts`: キーの書き方の読み方 `splitCombo`・判定 `matchKey`・表示 `keyLabel`（修飾キーは ⌃⌥⇧⌘ の順）・押している修飾キー `modifiersLabel`・押したキーから書き方 `comboOf`・比べる `normalizeCombo`・`sameCombo`・1〜9 の `digitKeys`
- `KeyHint.tsx`: 表示 `useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・変えたキー `useKeyOverrides`
- `storage.ts`: 利用者が変えたキー（項目の id → いまのキーの全部。既定と同じなら消す）
- `useCommandShortcuts.ts`（殻の keydown。`keyCaptureProps` を付けた要素の中では走らせない）・`commandHandler.ts`（部品の操作を run から呼ぶ）

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーを覚える鍵なので、あとで変えない。`localKey`・`fixedKey` には効く場所 `where`（設定の一覧のバッジ）を書く。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- 2 つの書き方を比べるときは、文字列の `===` でなく `sameCombo`（書いた順・大文字と小文字だけの違いは同じキー）。
- 判定と表示は宣言でなく、いまのキー（変えたキー → 既定）を読む。変えられないキーは変えた値を見ない。部品の判定は日本語入力の変換中のキーに合わない。
- 描く中でキーを読むときは `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す（描く中で保存を直に読まない）。
- 作ったときのキーで受ける仕組み（Monaco の登録）は `subscribeKeyOverrides` で付け直す。
- 1〜9 をまとめて持つ項目は `digits` を付けて `digitKeys` で書く。何番目かは数字のキーの位置で決め（`ctx.digit`・`matchDigitOf`）、修飾キーの組ごとに 1〜9 がそろわない値は読まない。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。押している修飾キーでボタンを光らせるのは `holdsKeyOf`。
