# 設定の画面（`features/settings`）

アプリの設定ダイアログ `SettingsDialog`（`openSettings(section)`。開いていればその節へ）と設定値の宣言の束ね。受け入れ: `docs/features.md` の `SET-`。

## 地図
- `ui/points.ts`: `settingsSections`・`settingsItems`（`scope`: `app`/`project`、共通 `common: true`、差し込み先 `after`）・`settingsSlots`（updates）・`settingsWatchers`（projects→⌘K）・`editorKeyLists`（files・notes）・`globalKeyRows`（meetingRecording）
- `ui/SettingsItems.tsx`: 欄を並べる `SettingsItems`（`after` で差し込み先を分ける）・`SettingsMark`・`useSettingsFocus`・`SettingsShown`
- 設定の店は土台の `useAppSettings`。節と欄の部品は各機能の `ui/settings/`
- `ui/shortcuts/`: 「ショートカット」の節 `ShortcutSettings`（行・`KeyCaptureField`・探す欄・エディタのキー・書き出し / 読み込み・計算 `*Model.ts`・`report.ts`）。並び `layout.ts`。行を開く `openShortcutRow`。⌘/ は `ui/commands.ts`
- `core/`: AI の `list_shortcuts`（知らされた一覧を覚えるだけ。絞り方は探す欄と同じ `shortcutQuery`）
- 値の表 `@shared/<機能>/settings.ts`（`setting({ default })`）・PUT の zod は `core/settings.ts`（`defineSettingSchemas`。漏れは型検査で落ちる）。束ね `@/app/shared/settings.ts`・`@/app/core/settings.ts`

## 決まり
- 欄は持ち主の `@shared/<機能>/settingsNames.ts` の `…_SETTINGS_NAMES` に画面順で置き、宣言・文言・⌘K・AI が読む（漢字には読み、英字も）。節が自分で描く欄は `…_DRAWN_ITEMS` を `drawnSettingsItems` で登録し `SettingsMark` で包む（`openSettings(節, { focus })` で光る）。特定欄の直後へ差し込むときは `after` と `<SettingsItems after={...} />` で分ける（省略時は既定の `SettingsItems` に入る。`registry.test.ts` が検査）。
- 上の機能が設定の変更に挟む処理は `SettingsApi.onUpdate`（`before` は保存前で throw すれば断る、`after` は保存後で応答の前に待つ。PUT /api/settings だけ）。
- アプリの設定は下書きにせず、選んだらすぐ `saveSettings`（応答を待たずに店へ入れ、失敗したら読み直して投げる）。待たずにお知らせで済ませる欄は `applySettings`。
- 欄は `CommitInput`（欄外・Enter で保存）・`ChoiceField`・`SwitchField`・`OpenPlaceField`（選択肢と文言を受ける）。キー表示は `useCommandKeys`。
- API キーは保存後に欄を消し、`has_api_key` だけ出す。
- キーの登録の一覧に項目を足したら、`SHORTCUT_LAYOUT` のまとまりにもちょうど 1 回足す（`registry.test.ts` が検査）。変えられないキーは各まとまりの下に見るだけで並ぶ。
- キーを覚える欄・押したキーで探す欄は `keyCaptureProps` と `useKeyCapture` で殻のキーを走らせず覚える。Enter・Esc は閉じ、Tab は外へ動く。修飾キー 2 回は ⇧⇧、⌘⌥⌃ 付きのあとは 1 秒だけ 2 つ目を待つ（`sequenceCaptureModel.ts`）。
- 覚えたキーと既定に戻すキーは `judgeKeys` にかける: 断るなら理由を出して待ち、同じ場所のほかの操作が使うなら「付け替える」（既定に戻すときは確かめのダイアログ）で相手から外す（`reassignChanges`）。付け替え元は待つ間に見せ（`reassignModel.ts`）、外したキーなどの知らせは両方の行の下に、次に変えるまで出す。

## 落とし穴
- 書きかけは、ほかで変わっても保つ（ピントのある間はほかの変更で書き換えない）。
- テスト: `ui/**/*.test.ts`・`core/*.test.ts`・`@/app/core/settings.test.ts`。
