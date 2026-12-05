# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K に出す操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置き、判定・表示・⌘K が同じ一覧を読む。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・効く場所 `placesOf`・`whereOf`（⌘K の操作は `EVERYWHERE`）・変えられるか `isChangeable`・`isCommand`・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・チップ `keyChipsOf`（1〜9 は修飾キーの組で 1 つ）・判定 `matchKeyOf`・`matchDigitOf`・殻の判定 `runCommandKey`・変える `setKeysOf`（何項目でも 1 回で保存）・`setEntryKeys`・`resetAllKeys`
- `keyRules.ts`: 付ける前の守り `judgeKeys`（断る理由・同じ場所のほかの項目から付け替えるキー・付けたあとの知らせ）・外せるか `canLeaveKeys`
- `keyCombo.ts`: キーの書き方の読み方 `splitCombo`・判定 `matchKey`・表示 `keyLabel`（修飾キーは ⌃⌥⇧⌘ の順）・押している修飾キー `modifiersLabel`・押したキーから書き方 `comboOf`・比べる `normalizeCombo`・`sameCombo`・1〜9 の `digitKeys`・メニューの書き方 `menuAcceleratorOf`
- `KeyHint.tsx`: 表示 `useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・変えたキー `useKeyOverrides`
- `storage.ts`: 利用者が変えたキー（項目の id → いまのキーの全部。既定と同じなら消す）
- `useCommandShortcuts.ts`（殻の keydown。`keyCaptureProps` を付けた要素の中では走らせない）・`commandHandler.ts`（部品の操作を run から呼ぶ）

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーを覚える鍵なので、あとで変えない。`localKey`・`fixedKey` には効く場所 `where`（設定の一覧のバッジ。2 か所で効くキーは並べる）を書く。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- `localKey` の `typing: false` は文字を打たない場所（木・一覧など。修飾キーのない文字も付けられ、場所の中の名前の欄などでは合わない）で、同じ `where` の項目はそろえる。閉じる・やめる・決めるのキーは `required`（全部は外せない）。`fixedKey` の `reserved` は Mac・アプリのメニューが取るキーで、どの項目にも付けない。
- 既定のキーは、どこでも効くキーどうし（使えるとき `when` が違っても）・同じ場所どうしでぶつけない（`@/app/renderer/registry.test.ts` が `judgeKeys` で見る）。キーを変える所は付ける前に `judgeKeys` を通す。
- 書き方を比べるのは `===` でなく `sameCombo`（書いた順・大文字と小文字だけの違いは同じキー）。
- 判定と表示は宣言でなく、いまのキー（変えたキー → 既定）を読む。変えられないキーは変えた値を見ない。部品の判定は日本語入力の変換中のキーに合わない。
- 描く中でキーを読むときは `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す（描く中で保存を直に読まない）。
- 作ったときのキーで受ける仕組み（Monaco の登録）は `subscribeKeyOverrides` で付け直す。
- アプリのメニューに出す操作は `shell/appMenu.ts` の `appMenuItems` に入れる（名前といまのキーを送る。ページにピントがあってもメニューから届く）。ピントのある所に頼む操作は `shell/focusedActions.ts`。
- 1〜9 をまとめて持つ項目は `digits` を付けて `digitKeys` で書く。何番目かは数字のキーの位置で決め（`ctx.digit`・`matchDigitOf`）、修飾キーの組ごとに 1〜9 がそろわない値は読まない。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。押している修飾キーでボタンを光らせるのは `holdsKeyOf`。
