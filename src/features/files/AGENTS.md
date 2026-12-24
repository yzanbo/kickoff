# ファイル（`features/files`）

プロジェクトの「ファイル」「検索」と、別ウィンドウの「ファイル」・返答のファイルのチップ。変更・履歴は `src/features/git/AGENTS.md`。受け入れ: `docs/features/code.md`。

## 地図
- `core/files.ts`（読み書き・保存前の登録先 `addBeforeWrite`。土台の `workplaceFiles`、ほかの機能へは `FilesApi`）・`core/search.ts`・`core/routes/files.ts`（`@shared/files/contract.ts`・`workdirInput`）・`core/tools.ts`（`open_file`）
- 画面（`ui/`）の地図と落とし穴は `ui/AGENTS.md`

## 決まり
- ファイルの操作は `@/foundation/core/files`。開き方は `openFileTab` 1 つ（キーは `fileTabKeyOf`）。木の行は `FILE_DRAG` で運ぶ（フォルダも。tasks が読む）。
- 書きかけは種類によらず、閉じる・名前の変更・ゴミ箱・置換の前に数える（`dirtyAmong`。ほかのウィンドウの分もメインを通して待つ）。名前を変えたら `relocate`、ゴミ箱なら `forget`（ほかのウィンドウのタブには `fileMoved`・`fileTrashed` で届く）。
- 新しいファイルは名前を書いてから作る。途中のフォルダのリンクを確かめる（作業場所の外に作らない）。
- ピントは差分の「編集」・新しいファイルから来たときだけ置く。
- 印と置き換えはコアと同じ `searchMatch`。置換は結果の行だけ（探したあとで変わった行はしない）。
- チップにするのはチャットの画面の中だけ。開き方は `open` 1 つで、左クリックは設定 `fileOpenIn`（ツールパネル / 別ウィンドウ、`@shared/files/settingsNames.ts`、計算は `linkPlace.ts`、⌘クリックはツールパネル）、右クリック `FileMenu` は「ツールパネルのファイルで開く」「別ウィンドウで開く」。開く範囲（`useOpenScope`）が受けるなら、設定によらずその範囲で中身を開く。
- 共通チャットは別ウィンドウ固定（「ツールパネルのファイルで開く」「ツールパネルに戻す」`noDock` なし）。別ウィンドウ不可時はツールパネル（共通は開かない）。⌘F は `MonacoFindBar` / `kit/FindBar`。

## 落とし穴
- 読み込みに失敗しても、作業場所の切り替えの行（`workplaceBar`。履歴のタブも）はエラーより先に描く（断られた作業場所を選び直せる）。もうないワークツリーは `ProjectViewHost` が、一覧を取り直して確かめてから本体へ戻して知らせる（確かめる間は、初めてなら描かない）。
- 保存・未保存の印は `useDocument`（409 は `DocumentConflictNotice`）。タブの「●」は未保存の登録簿で引く（モジュールの変数に持たない）。
- テスト: `core/routes.test.ts`・`ui/**/*.test.ts`。
