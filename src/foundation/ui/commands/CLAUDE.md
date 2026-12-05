# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K の操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置き、判定・表示・⌘K が同じ一覧を読む。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・場所 `placesOf`・`whereOf`（⌘K の操作は `EVERYWHERE`）・`isChangeable`・`isCommand`・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・チップ `keyChipsOf`・判定 `matchKeyOf`・`matchDigitOf`・殻 `runCommandKey`・変える `setKeysOf`（1 回で保存）・`setEntryKeys`・`resetAllKeys`
- `keyRules.ts`: 付ける前の守り `judgeKeys`（断る理由・付け替えるキー・付けたあとの知らせ）・行にいつも出す知らせ `shadowNotesOf`・外せるか `canLeaveKeys`・`isShellSpareKey`
- `keyCombo.ts`: 書き方の読み方 `splitCombo`・判定 `matchKey`・表示 `keyLabel`（⌃⌥⇧⌘ の順）・押している修飾キー `modifiersLabel`・押したキーから `comboOf`・比べる `normalizeCombo`・`sameCombo`・1〜9 の `digitKeys`・メニュー `menuAcceleratorOf`
- `KeyHint.tsx`: 表示 `useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・変えたキー `useKeyOverrides`
- `storage.ts`: 利用者が変えたキー（項目の id → いまのキーの全部。既定と同じなら消す）
- `useCommandShortcuts.ts`（殻の keydown。`keyCaptureProps` の中は走らせない）・`keyPlaces.ts`（エディタ・ターミナルの中の振り分け）・`commandHandler.ts`（部品の操作を run から呼ぶ）

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーの鍵なので変えない。`localKey`・`fixedKey` には効く場所 `where`（設定のバッジ。2 か所は並べる）を書く。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- `localKey` の `typing: false` は文字を打たない場所（木・一覧など。修飾キーのない文字も付けられ、中の欄では合わない）で、同じ `where` の項目はそろえる。閉じる・やめる・決めるのキーは `required`（全部は外せない）。`fixedKey` の `reserved` は Mac・アプリのメニューが取るキーで、どの項目にも付けない。
- 既定のキーは、どこでも効くキーどうし（`when` が違っても）・同じ場所どうしでぶつけない（`app/renderer/registry.test.ts` が見る）。キーを変える所は付ける前に `judgeKeys` を通す。
- 判定と表示は宣言でなく、いまのキー（変えたキー → 既定）を読む。変えられないキーは変えた値を見ない。部品の判定は変換中のキーに合わない。
- 描く中では `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す（保存を直に読まない）。
- 作ったときのキーで受ける仕組み（Monaco の登録）は `subscribeKeyOverrides` で付け直す。比べるのは `===` でなく `sameCombo`。
- エディタ・ターミナルは `registerKeyPlaces` で要素と中の場所を登録し（Monaco は files の `attachKeyPlaces`、CodeMirror は `baseExtensions` の `places`、ターミナルは only に `isShellSpareKey`）、中では、その場所のキーのほかは、どこでも効くキーを先にする。`shadowsEverywhere` の `fixedKey`（⌘[ など）は、部品が使わなくても止める。
- アプリのメニューの操作は `shell/appMenu.ts` の `appMenuItems`（ページにピントがあっても届く）。ピントのある所に頼む操作は `focusedActions.ts`。
- 1〜9 をまとめる項目は `digits` と `digitKeys`。何番目かは数字のキーの位置（`ctx.digit`・`matchDigitOf`）で、修飾キーの組ごとに 1〜9 がそろわない値は読まない。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。押している修飾キーで光らせるのは `holdsKeyOf`。
