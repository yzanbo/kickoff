# ファイルの画面（`features/files/ui`）

ツールパネルの「ファイル」「検索」・別ウィンドウの「ファイル」・返答のファイルのチップと、⌘K のファイルの節。

## 地図
- `EditorTab`（worktrees の全変更も読む）・`FilesPane`・`FileTree`・`useFileOps`・`fileMenuItems`（パスの組は `PathMenuItems`）・`fileTabKinds.ts`（`projectFileTabKind`）・`useFileTabs`・`ProjectFileTab`
- `FileView`（プレビューの種類 `usePreviewMode`。draw.io は土台 `kit/drawio`）・`useFileDocument`（保存していないコードの控え `fileDrafts.ts`）・`CodeEditor`（`readOnly`・`transformQuoteCode`・`onEditorReady`。入口 `ui/index.ts` から `LazyCodeEditor` と `useCodeMenu` を公開）・`monacoEditor.ts`（付け足し `codeEditorParts.ts`・キー `monacoKeys.ts`・キーの一覧 `monacoKeyList.ts`）・`editorModels.ts`・`SideFileView`
- 自分の作業場所を持つタブ `openPlacedFile`・`ProjectFileFrame`（タスク関連ウィンドウ）。画面の作業場所のタブとはキーを分ける（別のワークツリーのファイルに保存しない）
- `useProjectSearch`・`useSearchReplace`・`filesStore.ts`（作業場所ごとの一覧の店）・`links/`（chat の `chatFileLinks` の実装）・土台の `workplaceFilesSources`（下の機能が読む一覧）
- Git の状態・差分のタブは拡張点 `filesGit.ts` で受ける（git が登録。files は git を読まない）
- ⌘K の「ファイル」の節 `paletteSource.tsx`（計算 `filePaletteModel.ts`）。AI の `open_file`・`open_diff` で開いたものは chat の登録先 `aiOpenRecents` で最近開いたものに載せる。差分の行（「〇〇 の変更」）は頼み `change` を「変更」が受け、一覧を読んでからそのファイルを選ぶ（`useOpenChangeRequest.ts`）

## 落とし穴
- 書きかけは控えに残す（合計 200 万文字まで。秘密のファイル `secretFiles.ts` は残さない）。日数では消さず、ゴミ箱・名前の変更・プロジェクトとワークツリーの削除で片付ける。まだ表示していないタブは未保存の登録簿に載らないので、「●」を出すとき・閉じるとき・ゴミ箱に入れるときは控えも見る（`storedFileDraft.ts`・`fileDraftUnder`）。残らない書きかけは、ファイルの別ウィンドウも閉じる前に聞く。
- Monaco のモデルの住所は部品ごと（同じ住所を 2 つ作ると画面ごと落ちる）。作り直さず `updateOptions`。Monaco を上げたら `monacoEditor.ts` の頭のとおり入口を、`monacoInternals.d.ts`（中のモジュールの型。画面のエイリアスで読む）も見直す。
- Monaco の選択はページの選択にならない（チャットに足す選択は `registerCodeSelection`）。
- 右クリックは Monaco のメニューを切り `useCodeMenu` にそろえる。`.code-editor` の `monaco-component` は外さない（入れ物の下の shadow DOM へ色の変数を届ける）。
- チップの開く関数は同じものにして Markdown を描き直させない。remark の差し込みは一覧を受け取らず、開けるかはリンクの部品が `createFileLookup` から読む。
- ⌘K のファイルの節は、一覧の全部の行を打ったときだけ作る（何も打たないときは、⌘K が最近開いたものの行を引く分だけ。`openedPathsIn`）。行の計算には打った言葉でなく打っているかを渡す（言葉を入れると、打つたびに 2 万行を作り直す）。
