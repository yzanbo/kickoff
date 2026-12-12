# ファイル（`features/files`）

プロジェクトの「ファイル」「検索」と、チャットの右の欄のファイル・返答のファイルのチップ。変更・履歴は `src/features/git/CLAUDE.md`。受け入れ: `docs/features.md` の `CODE-`。

## 地図
- `core/files.ts`（読み書き。土台の `workplaceFiles`、ほかの機能へは `FilesApi`）・`core/search.ts`・`core/routes/files.ts`（`@shared/files/contract.ts`・`workdirInput`）・`core/tools.ts`（`open_file`）
- `ui/EditorTab`（worktrees の全変更も読む）・`FilesPane`・`FileTree`・`useFileOps`・`fileMenuItems`（パスの組は `PathMenuItems`）・`ui/fileTabKinds.ts`・`useFileTabs`・`ProjectFileTab`
- `ui/FileView`（プレビューの種類 `usePreviewMode`。draw.io は土台 `kit/drawio`）・`useFileDocument`・`CodeEditor`・`monacoEditor.ts`（付け足し `codeEditorParts.ts`・キー `monacoKeys.ts`・キーの一覧 `monacoKeyList.ts`）・`editorModels.ts`・`SideFileView`
- `ui/useProjectSearch`・`useSearchReplace`・`ui/filesStore.ts`（作業場所ごとの一覧の店）・`ui/links/`（chat の `chatFileLinks` の実装）・土台の `workplaceFilesSources`（下の機能が読む一覧）
- Git の状態・差分のタブは拡張点 `ui/filesGit.ts` で受ける（git が登録。files は git を読まない）
- ⌘K の「ファイル」の節 `ui/paletteSource.tsx`（計算 `filePaletteModel.ts`）

## 決まり
- ファイルの操作は `@/foundation/core/files`。開き方は `openFileTab` 1 つ（キーは `fileTabKeyOf`）。木の行は `FILE_DRAG` で運ぶ（フォルダも。tasks が読む）。
- 書きかけは種類によらず、閉じる・名前の変更・ゴミ箱・置換の前に数える（`dirtyUnder`。右の欄のファイルも）。名前を変えたら `relocate`、ゴミ箱なら `forget`。
- 新しいファイルは名前を書いてから作る。途中のフォルダのリンクを確かめる（作業場所の外に作らない）。
- ピントは差分の「編集」・新しいファイルから来たときだけ置く。
- 印と置き換えはコアと同じ `searchMatch`。置換は結果の行だけ（探したあとで変わった行はしない）。
- チップにするのはチャットの画面の中だけ。開き方は `open` 1 つで、`FileMenu` は 1 つだけ描く。右の欄を置けないとき、共通のチャットは別ウィンドウで開き「ツールパネルのファイルで開く」を出さない（`openInEditor` が `null`。開く場所は `ui/links/linkPlace.ts`）。⌘F はエディタなら `MonacoFindBar`、ほかは `kit/FindBar`。

## 落とし穴
- 読み込みに失敗しても、作業場所の切り替えの行（`workplaceBar`。履歴のタブも）はエラーより先に描く（断られた作業場所を選び直せる）。もうないワークツリーは `ProjectViewHost` が描く前に本体へ戻して知らせる。
- 保存・未保存の印は `useDocument`（409 は `DocumentConflictNotice`）。タブの「●」は未保存の登録簿で引く（モジュールの変数に持たない）。
- Monaco のモデルの住所は部品ごと（同じ住所を 2 つ作ると画面ごと落ちる）。作り直さず `updateOptions`。Monaco を上げたら `monacoEditor.ts` の頭のとおり入口を、`monacoInternals.d.ts`（中のモジュールの型。画面のエイリアスで読む）も見直す。
- Monaco の選択はページの選択にならない（チャットに足す選択は `registerCodeSelection`）。
- 右クリックは Monaco のメニューを切り `useCodeMenu` にそろえる。`.code-editor` の `monaco-component` は外さない（入れ物の下の shadow DOM へ色の変数を届ける）。
- チップの開く関数は同じものにして Markdown を描き直させない。remark の差し込みは一覧を受け取らず、開けるかはリンクの部品が `createFileLookup` から読む。
- テスト: `core/routes.test.ts`・`ui/**/*.test.ts`。
