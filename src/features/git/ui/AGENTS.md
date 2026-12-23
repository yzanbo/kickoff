# Git の画面（`features/git/ui`）

変更・差分・履歴の画面と、⌘K のコミット・ブランチの節。

## 地図
- files の登録先 `filesGit.ts`・変更・差分（`ChangesPane`・`DiffView`・`ChangedFiles`・`DiffStack`。表は土台 `diff/`）・履歴（`history/`。確かめの表 `BRANCH_ACTION_UI`・操作 `GitCommandPalette`・右クリック `Commit*Menu`・詳細 `useHistoryDetail`。ワークツリーの印 `workplaceDecor`）。
- ⌘K のコミット・ブランチの節 `paletteSource.tsx`（計算 `gitPaletteModel.ts`）。コミットはコアの `commitSearch.ts` が履歴と同じ範囲を ⌘K と同じ照合で探す（`git log --grep` は表記の揺れを当てられない）。ブランチは頼み `branch` を履歴が受け、左の一覧のその行とコミットを選ぶ（checkout しない。`history/useOpenBranchRequest.ts`）。AI の `open_tool_view` も同じ頼みで開く（`branchAiItem`）。
- 履歴の左の一覧でブランチを押すと、ファイルの絞り込みを外し、先端を含むページまで読み込んで表の行を表示する（`history/useHistoryRefJump.ts`）。同じ行を押し直したときも、そのコミットまでスクロールする。

## 落とし穴
- ⌘K のブランチの節は名前といまのブランチかだけを読む（`git/branch-names`。履歴の `git/refs` は追いかけている先との差・リモート・退避まで読むので、開くたびには使わない）。最近開いたコミットの題は 1 回の git で読む。
- Git の状態は作業場所ごとの店 `statusStore.ts` 1 つ。知らせが続いても最初から 1.5 秒で取り直す。
- 差分の表の行のクラスは `line-add` など（タイムラインの `.diff-add` と別）。`ui:diff-layout` はどの差分でも共通。
- Git の外・未追跡・未保存なら行の横の色の線・変更の記録を出さない。
- プッシュの送り先を聞くのは `pushTargetAsk.ts`（変更・履歴・PR が使う）。
- 操作のポップオーバーは閉じて実行し、終えたら状態（`applyStatus`）と履歴を取り直す。
