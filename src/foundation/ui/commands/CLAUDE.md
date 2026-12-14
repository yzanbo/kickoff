# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K の操作と、どこでも効く・その場所だけで効く・変えられないキーの 1 つの一覧。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・場所 `placesOf`・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・チップ `keyChipsOf`・判定 `matchKeyOf`・`matchDigitOf`・変える `setKeysOf`・`setEntryKeys`・`resetAllKeys`
- `runCommands.ts`: 殻 `runCommandKey`・`commandContext`・⌘K の行 `paletteCommands`（相手 `paletteTarget(s)`）・`runCommand`
- `keyRules.ts`: 付ける前の守り `judgeKeys`・行の知らせ `shadowNotesOf`・`canLeaveKeys`・`isShellSpareKey`。2 回押すキーの守り `sequenceRules.ts`
- `keyCombo.ts`: 読む `splitCombo`・判定 `matchKey`・表示 `keyLabel`・押したキーから `comboOf`・比べる `sameCombo`・1〜9 の `digitKeys`
- 2 回押すキー: 書き方 `keySteps.ts`（`doubleTap`・`keySequence`）・待つ・走らせる `keySequences.ts`（`pendingStep`・`runSequenceKey`・`runDoubleTap`）
- `keyNotations.ts`: メニュー `menuAcceleratorOf`・押したキー `keyInputOf`・読み上げ `ariaKeysOf`
- `KeyHint.tsx`: 表示 `useCommandShortcut`・`useCommandKeys`・`KeyHint`・`withKey`・ボタン `useCommandKeyProps`・変えたキー `useKeyOverrides`
- 殻の keydown `useCommandShortcuts.ts`（`keyCaptureProps` の中は走らせない）・エディタ・ターミナルの中 `keyPlaces.ts`・部品へ `commandHandler.ts`・ピントの所へ `focusedActions.ts`・別ウィンドウから `mainWindowRequests.ts`

## 決まり
- 宣言は機能の `ui/keys.ts`、入れるのは `ui/contributes.ts`。id は変えたキーの鍵なので変えない。場所 `where` は名前で並べる（呼び名は `whereLabel`）。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- `localKey` の `typing: false` は文字を打たない場所で、同じ `where` はそろえる。閉じる・やめる・決めるは `required`。`reserved`（Mac・メニューが取るキー）はどの項目にも付けない。
- 既定のキーは、どこでも効くキーどうし（`when` が違っても）・同じ場所どうしでぶつけない（`registry.test.ts`）。変える所は付ける前に `judgeKeys` を通す。
- 判定と表示は、いまのキー（変えたキー → 既定）を読む。描く中は `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す。変換中のキーに合わない。
- キーのある操作のメニューの項目・ボタンは `command` に渡す（`MenuItem`・`IconButton`。ほかは `useCommandKeyProps`）。押す操作がキーと違えば渡さない。
- Monaco は `subscribeKeyOverrides` で付け直す。
- エディタ・ターミナルは `registerKeyPlaces` で要素と場所を登録し（Monaco は files の `attachKeyPlaces`、CodeMirror は `places`、ターミナルは `isShellSpareKey`）、中はその場所のキーのほかは、どこでも効くキーが先。`shadowsEverywhere` の `fixedKey` は部品が使わなくても止める。
- メニューの操作は `shell/appMenu.ts`。入れ子の文書が使わないキー（F キー・矢印などは除く）はメニューから渡し直す（枠は `keyForwardingFrameProps`。Esc は囲むダイアログを閉じる）。
- 2 回押すキー（`"shift shift"`・`"mod+k mod+s"`）はどこでも効く操作だけ・1 つ目は ⌘⌥⌃ 付き・メニューに出さない。2 つ目は時間切れなしで待ち、Esc でやめ、合わないキーは捨てる。待つ間は入れ子の文書のキーもメインプロセスが受ける（`setKeyWait`）。修飾キー 2 回は `@shared/foundation/doubleTap`。
- 1〜9 をまとめる項目は `digits` と `digitKeys`（`ctx.digit`・`matchDigitOf`）。修飾キーはちょうど書いたものだけ（mod は Mac で ⌘）。
- 効くウィンドウは `windows`。`fromPopout: "main"` は走らせられなければ本体で。
