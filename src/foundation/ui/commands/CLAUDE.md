# キーの登録の一覧（`src/foundation/ui/commands`）

⌘K の操作と、どこでも効く・その場所だけで効く・変えられないキーを 1 つの一覧に置き、判定・表示・⌘K が同じ一覧を読む。

## 地図
- `commands.ts`: 一覧 `commands`・宣言 `localKey`・`fixedKey`・`keyItems`・場所 `placesOf`・`whereOf`（⌘K の操作は `EVERYWHERE`）・既定 `defaultKeysOf`・いまのキー `currentKeysOf`・チップ `keyChipsOf`・判定 `matchKeyOf`・`matchDigitOf`・殻 `runCommandKey`・変える `setKeysOf`・`setEntryKeys`・`resetAllKeys`
- `keyRules.ts`: 付ける前の守り `judgeKeys`・行にいつも出す知らせ `shadowNotesOf`・外せるか `canLeaveKeys`・`isShellSpareKey`
- `keyCombo.ts`: 読む `splitCombo`・判定 `matchKey`・表示 `keyLabel`・修飾キー `modifiersLabel`・押したキーから `comboOf`・比べる `normalizeCombo`・`sameCombo`・1〜9 の `digitKeys`
- `keyNotations.ts`: ほかの書き方へ（メニュー `menuAcceleratorOf`・押したキー `keyInputOf`）
- `KeyHint.tsx`: 表示 `useCommandKeys`・`useCommandKeyList`・`KeyHint`・`withKey`・変えたキー `useKeyOverrides`
- `storage.ts`: 変えたキー（id → いまのキーの全部）
- 殻の keydown `useCommandShortcuts.ts`（`keyCaptureProps` の中は走らせない）・エディタ・ターミナルの中 `keyPlaces.ts`・部品の操作を呼ぶ `commandHandler.ts`・ピントのある所へ頼む `focusedActions.ts`・別ウィンドウから本体へ `mainWindowRequests.ts`

## 決まり
- 宣言は機能の `ui/keys.ts`、一覧に入れるのは `ui/contributes.ts`。id は変えたキーの鍵なので変えない。`localKey`・`fixedKey` は効く場所 `where`（設定のバッジ）を書く。足したら settings の `SHORTCUT_LAYOUT` にも足す。
- `localKey` の `typing: false` は文字を打たない場所（木・一覧など）で、同じ `where` の項目はそろえる。閉じる・やめる・決めるは `required`（全部は外せない）。`fixedKey` の `reserved`（Mac・アプリのメニューが取るキー）はどの項目にも付けない。
- 既定のキーは、どこでも効くキーどうし（`when` が違っても）・同じ場所どうしでぶつけない（`registry.test.ts` が見る）。変える所は付ける前に `judgeKeys` を通す。
- 判定と表示は、いまのキー（変えたキー → 既定。変えられないキーは既定だけ）を読む。描く中は `useKeyOverrides` の値を `keyLabelsOf`・`holdsKeyOf` に渡す。部品の判定は変換中のキーに合わない。
- 作ったときのキーで受ける Monaco は `subscribeKeyOverrides` で付け直す。比べるのは `sameCombo`（`===` でなく）。
- エディタ・ターミナルは `registerKeyPlaces` で要素と中の場所を登録し（Monaco は files の `attachKeyPlaces`、CodeMirror は `places`、ターミナルは `isShellSpareKey`）、中はその場所のキーのほかは、どこでも効くキーが先。`shadowsEverywhere` の `fixedKey`（⌘[ など）は部品が使わなくても止める。
- アプリのメニューの操作は `shell/appMenu.ts` の `appMenuItems`。入れ子の文書（ページ・図など）が使わないキー（Fn の印の F キー・矢印などは除く）はメニューから戻り、その要素で押したキーになる（Esc は囲むダイアログを閉じる。渡し直す枠は `keyForwardingFrameProps`）。
- 1〜9 をまとめる項目は `digits` と `digitKeys`（何番目かは数字のキーの位置 `ctx.digit`・`matchDigitOf`。修飾キーの組ごとに 1〜9 がそろわない値は読まない）。
- 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘、ctrl は ⌃）。
- 効くウィンドウは `windows`。`fromPopout: "main"` は別ウィンドウで走らせられなければ本体で走らせる（探す・作る・設定。本体の部分の開閉・前の画面には付けない）。
