# タスク関連ウィンドウ（`features/tasks/ui/related`）

1 件の画面で押したものをタブで並べる別ウィンドウ（タスクごとに 1 つ・本体より前）。受け入れ: TSK-064。

- `TaskOpenScope`: 中で押したものをこのウィンドウで開く範囲（受けるのは同じプロジェクトの `TaskItem` だけ。チャットとほかのタスクは本体）
- `taskItem.ts`・`taskItemKinds.ts`: 開ける種類とタブの開き方。種類を足すときは `TaskItem`・`taskItemOf`・`OPENERS`
- `relatedWindow.ts`: 開く `openTaskItem`・頼みを受ける `startRelatedWindow`
- `RelatedWindowPage`・`RelatedSidebar`・`relatedSurface.ts`・`relatedModel.ts`: 中身・一覧・タブの欄・計算
- 消えた（タスク・プロジェクト）ときは `relatedEnd`。知らせの届く順に頼らず、いまの値だけで決める。人が消すときは `taskActions.ts` の `deleteTask` が、消す前に全部のウィンドウで確かめる（`prepareLeave`。失敗したら何も捨てない）。そのタスクの別ウィンドウを足したら `taskWindowHeads` に足す
- コードのタブは `followPlacedFiles`、ノートは `noteMoved` と notes の `closeTrashedNoteTabs` が付いていく

`detail/` と同じ計算・行は `tasks/ui/` の直下と `parts/` に置く（`detail/` がここを読むので、ここから `detail/` は読まない）。
