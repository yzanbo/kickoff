# タスク関連ウィンドウ（`features/tasks/ui/related`）

1 件の画面で押したものをタブで並べる別ウィンドウ（タスクごとに 1 つ・本体より前）。受け入れ: TSK-064。

- `TaskOpenScope`: 中で押したものをこのウィンドウで開く範囲（受けるのは同じプロジェクトの `TaskItem` だけ。チャットとほかのタスクは本体）
- `taskItem.ts`・`taskItemKinds.ts`: 開ける種類とタブの開き方。種類を足すときは `TaskItem`・`taskItemOf`・`OPENERS`
- `relatedWindow.ts`: 開く `openTaskItem`・頼みを受ける `startRelatedWindow`
- `RelatedWindowPage`・`RelatedSidebar`・`relatedSurface.ts`・`relatedModel.ts`: 中身・一覧・タブの欄・計算

`detail/` と同じ計算・行は `tasks/ui/` の直下と `parts/` に置く（`detail/` がここを読むので、ここから `detail/` は読まない）。
