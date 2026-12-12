# 設定の画面（`features/settings`）

アプリの設定のダイアログ `SettingsDialog`（部品からは `openSettings(section)`。開いていればその節へ）と、設定の値の宣言の束ね。受け入れの一覧: `docs/features.md` の `SET-`。

## 地図
- `ui/points.ts`: 拡張点 `settingsSections`・`settingsItems`（`scope: "app"` はアプリの設定、`project` は `ProjectEditDialog`。共通の設定に出す節は `common: true`、並べるのは `projectSettingsSections`。`shownInCommon` は projects も使う）・節の外の場所 `SETTINGS_SLOTS`（updates が使う）・一覧の下に畳むエディタの専用のキー `editorKeyLists`（files・notes が入れる）
- アプリの設定の店は土台の `@/foundation/ui/settings/appSettings.ts`（`useAppSettings`・`saveSettings(patch)`・`applySettings(patch)`）。`ui/DisplaySettings`（`section: "display"` の欄を並べる）
- 節と欄の部品は各機能の `ui/settings/`
- `ui/shortcuts/`: 「ショートカット」の節 `ShortcutSettings`（行 `ShortcutRow`・キーを覚える欄 `KeyCaptureField`・探す欄 `ShortcutSearch`・エディタのキー `EditorKeyGroups`・書き出し / 読み込み `useShortcutFile`・計算 `*Model.ts`・コアへの知らせ `report.ts`）。まとまりと並び `layout.ts`。その行を開く `openShortcutRow`。⌘/ は `ui/commands.ts`
- `core/`: AI の `list_shortcuts`（知らされた一覧を覚えるだけ。絞り方は探す欄と同じ `@shared/settings/shortcutQuery.ts`）
- 値の表 `@shared/<機能>/settings.ts`（`setting({ default })`）・PUT の zod は機能の `core/settings.ts`（`defineSettingSchemas`）。束ね `@/app/shared/settings.ts`（`ALL_SETTINGS`）・`@/app/core/settings.ts`

## 決まり
- 設定の値の宣言は機能ごとの `@shared/<機能>/settings.ts`（表と zod の書き忘れは型検査で落ちる）。
- 上の機能が設定の変更に挟む処理は `SettingsApi.onUpdate`（`before` は保存前で throw すれば断る、`after` は保存後で応答の前に待つ）。PUT /api/settings の道だけに効く（コアの中の `k.settings.update` は通らない）。
- アプリの設定は下書きにせず、選んだらすぐ保存する。送るのは `saveSettings` だけ（応答を待たずに店へ入れ、失敗したら読み直して投げる）。待たずにお知らせで済ませる欄は `applySettings`。
- テキストの欄は `CommitInput`（欄の外を押す・Enter で保存）。選ぶ欄は `ChoiceField`・`SwitchField`。キーの文字は `useCommandKeys` でキーの登録の一覧から出す。
- API キーは保存したら欄を消し、置いたか（`has_api_key`）だけを出す。
- キーの登録の一覧に項目を足したら、`SHORTCUT_LAYOUT` のまとまりにもちょうど 1 回足す（`@/app/renderer/registry.test.ts` が見る）。変えられないキーは各まとまりの下に見るだけで並ぶ。
- キーを覚える欄・押したキーで探す欄は `keyCaptureProps` と `useKeyCapture` で、殻のキー（どこでも効くキーも）を走らせず覚えるだけにする。Enter・Esc はその欄を閉じるだけ、Tab は欄の外へ動く。修飾キー 2 回は ⇧⇧、⌘⌥⌃ 付きのキーのあとは 1 秒だけ 2 つ目を待つ（`sequenceCaptureModel.ts`）。
- 覚えたキーと既定に戻すキーは `judgeKeys` にかける: 断るなら理由を出して待ち、同じ場所のほかの操作が使うなら「付け替える」（既定に戻すときは確かめのダイアログ）で相手から外す（`reassignChanges`）。付け替え元は待つ間に見せ（`reassignModel.ts`）、外したキーなどの知らせは両方の行の下に、次に変えるまで出す。

## 落とし穴
- 書きかけは、ほかで変わっても保つ（ピントのある間はほかの変更で書き換えない）。
- テスト: `ui/points.test.ts`・`ui/shortcuts/*Model.test.ts`・`core/*.test.ts`・`@/app/core/settings.test.ts`。
