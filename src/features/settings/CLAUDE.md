# 設定の画面（`features/settings`）

アプリの設定のダイアログ `SettingsDialog`（`openSettings(section)`。開いていればその節へ）と、設定の値の宣言の束ね。受け入れ: `docs/features.md` の `SET-`。

## 地図
- `ui/points.ts`: 拡張点 `settingsSections`・`settingsItems`（`scope: "app"` はアプリの設定、`project` は `ProjectEditDialog`。共通に出すものは `common: true`・`shownInCommon`）・節の外の場所 `settingsSlots`（updates）・見せた節を受ける `settingsWatchers`（projects が ⌘K へ）・エディタの専用のキー `editorKeyLists`（files・notes）
- `ui/SettingsItems.tsx`: 欄を並べる `SettingsItems`・目印 `SettingsMark`・見せた節の知らせ `SettingsShown`
- アプリの設定の店は土台の `@/foundation/ui/settings/appSettings.ts`（`useAppSettings`・`saveSettings`・`applySettings`）
- 節と欄の部品は各機能の `ui/settings/`
- `ui/shortcuts/`: 「ショートカット」の節 `ShortcutSettings`（行・キーを覚える欄 `KeyCaptureField`・探す欄・エディタのキー・書き出し / 読み込み・計算 `*Model.ts`・コアへの知らせ `report.ts`）。まとまりと並び `layout.ts`。その行を開く `openShortcutRow`。⌘/ は `ui/commands.ts`
- `core/`: AI の `list_shortcuts`（知らされた一覧を覚えるだけ。絞り方は探す欄と同じ `@shared/settings/shortcutQuery.ts`）
- 値の表 `@shared/<機能>/settings.ts`（`setting({ default })`）・PUT の zod は機能の `core/settings.ts`（`defineSettingSchemas`。書き忘れは型検査で落ちる）。束ね `@/app/shared/settings.ts`・`@/app/core/settings.ts`

## 決まり
- 欄を足すときは、名前・探す言葉を持ち主の `@shared/<機能>/settingsNames.ts` に置き、宣言と文言はそれを読む（⌘K・AI も読む。漢字には読み、どれにも英字）。節が自分で描く欄は `drawnSettingsItems` で登録して `SettingsMark` で包む（`openSettings(節, { focus })` で光る。漏れは `registry.test.ts` が見る）。
- 上の機能が設定の変更に挟む処理は `SettingsApi.onUpdate`（`before` は保存前で throw すれば断る、`after` は保存後で応答の前に待つ。PUT /api/settings の道だけ）。
- アプリの設定は下書きにせず、選んだらすぐ `saveSettings`（応答を待たずに店へ入れ、失敗したら読み直して投げる）。待たずにお知らせで済ませる欄は `applySettings`。
- テキストの欄は `CommitInput`（欄の外を押す・Enter で保存）。選ぶ欄は `ChoiceField`・`SwitchField`。キーの文字は `useCommandKeys`。
- API キーは保存したら欄を消し、置いたか（`has_api_key`）だけを出す。
- キーの登録の一覧に項目を足したら、`SHORTCUT_LAYOUT` のまとまりにもちょうど 1 回足す（`registry.test.ts` が見る）。変えられないキーは各まとまりの下に見るだけで並ぶ。
- キーを覚える欄・押したキーで探す欄は `keyCaptureProps` と `useKeyCapture` で、殻のキーを走らせず覚えるだけにする。Enter・Esc はその欄を閉じるだけ、Tab は欄の外へ動く。修飾キー 2 回は ⇧⇧、⌘⌥⌃ 付きのキーのあとは 1 秒だけ 2 つ目を待つ（`sequenceCaptureModel.ts`）。
- 覚えたキーと既定に戻すキーは `judgeKeys` にかける: 断るなら理由を出して待ち、同じ場所のほかの操作が使うなら「付け替える」（既定に戻すときは確かめのダイアログ）で相手から外す（`reassignChanges`）。付け替え元は待つ間に見せ（`reassignModel.ts`）、外したキーなどの知らせは両方の行の下に、次に変えるまで出す。

## 落とし穴
- 書きかけは、ほかで変わっても保つ（ピントのある間はほかの変更で書き換えない）。
- テスト: `ui/points.test.ts`・`ui/shortcuts/*Model.test.ts`・`core/*.test.ts`・`@/app/core/settings.test.ts`。
