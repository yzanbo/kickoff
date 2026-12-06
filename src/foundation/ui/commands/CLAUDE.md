# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K の操作と、どこでも効く・その場所だけで効く・変えられないキーの 1 つの一覧。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・場所 `placesOf`・`whereOf`・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・チップ `keyChipsOf`・判定 `matchKeyOf`・`matchDigitOf`・変える `setKeysOf`・`setEntryKeys`・`resetAllKeys`
- `runCommands.ts`: 殻 `runCommandKey`・`commandContext`・`paletteCommands`・`runCommand`
- `keyRules.ts`: 付ける前の守り `judgeKeys`（押し方で見る）・行の知らせ `shadowNotesOf`・外せるか `canLeaveKeys`・`isShellSpareKey`
- `keyCombo.ts`: 読む `splitCombo`・`isKeyCombo`・判定 `matchKey`・表示 `keyLabel`・`modifiersLabel`・押したキーから `comboOf`・比べる `sameCombo`・1〜9 の `digitKeys`・`digitGroupsOf`
- `keyNotations.ts`: ほかの書き方へ（メニュー `menuAcceleratorOf`・押したキー `keyInputOf`・読み上げ `ariaKeysOf`）
- `KeyHint.tsx`: 表示 `useCommandShortcut`・`useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・`keyHints`・ボタン `useCommandKeyProps`・変えたキー `useKeyOverrides`
- `storage.ts`: 変えたキー（id → キーの全部）
- 殻の keydown `useCommandShortcuts.ts`（`keyCaptureProps` の中は走らせない）・エディタ・ターミナルの中 `keyPlaces.ts`・部品へ `commandHandler.ts`・ピントの所へ `focusedActions.ts`・別ウィンドウから本体へ `mainWindowRequests.ts`

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーの鍵なので変えない。`localKey`・`fixedKey` の場所 `where` は名前で並べる（呼び名は `whereLabel`）。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- `localKey` の `typing: false` は文字を打たない場所（木・一覧など）で、同じ `where` の項目はそろえる。閉じる・やめる・決めるは `required`（全部は外せない）。`reserved`（Mac・アプリのメニューが取るキー）はどの項目にも付けない。
- 既定のキーは、どこでも効くキーどうし（`when` が違っても）・同じ場所どうしでぶつけない（`registry.test.ts`）。変える所は付ける前に `judgeKeys` を通す。
- 判定と表示は、いまのキー（変えたキー → 既定）を読む。描く中は `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す。部品の判定は変換中のキーに合わない。
- キーのある操作のメニューの項目・ボタンは `command` に渡す（`MenuItem`・`IconButton`。ほかは `useCommandKeyProps`）。右端・説明・aria-keyshortcuts に出る。押す操作がキーと違えば渡さない。
- 作ったときのキーで受ける Monaco は `subscribeKeyOverrides` で付け直す。比べるのは `sameCombo`。
- エディタ・ターミナルは `registerKeyPlaces` で要素と場所を登録し（Monaco は files の `attachKeyPlaces`、CodeMirror は `places`、ターミナルは `isShellSpareKey`）、中はその場所のキーのほかは、どこでも効くキーが先。`shadowsEverywhere` の `fixedKey`（⌘[ など）は部品が使わなくても止める。
- アプリのメニューの操作は `shell/appMenu.ts` の `appMenuItems`。入れ子の文書（ページ・図など）が使わないキー（F キー・矢印などは除く）はメニューからその要素へ渡し直す（枠は `keyForwardingFrameProps`。Esc は囲むダイアログを閉じる）。
- 1〜9 をまとめる項目は `digits` と `digitKeys`（何番目かは `ctx.digit`・`matchDigitOf`）。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。
- 効くウィンドウは `windows`。`fromPopout: "main"` は別ウィンドウで走らせられなければ本体で（探す・作る・設定だけ）。
