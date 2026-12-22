# タスク関連ウィンドウ（`features/tasks/ui/related`）

1 件の画面で押したものをタブで並べる別ウィンドウ（タスクごとに 1 つ・本体より前）。受け入れ: TSK-064。

- `TaskOpenScope`: 中で押したものをこのウィンドウで開く範囲（受けるのは同じプロジェクトの `TaskItem` と共通のノートだけ。チャットとほかのタスクは本体）
- `taskItem.ts`・`taskItemKinds.ts`: 開ける種類とタブの開き方。種類を足すときは `TaskItem`・`taskItemOf`・`OPENERS`
- `relatedWindow.ts`: 開く `openTaskItem`（外に出したタブが同じものを見せていれば、そのウィンドウを前に出す）・始める `startRelatedWindow`。頼みの宛先と中身は `relatedRequests.ts`
- `tabWindow.ts`・`RelatedTabWindowPage`: タブを 1 つだけ外に出したウィンドウ（TSK-065）。どの種類も `moveTabOut` を通し、控えに残らない書きかけだけを聞き、受け取られてから元のタブを閉じる。移した先で同じものを開いていて書きかけがあれば断られ（`takeInto`）、元のタブが残る。送るのは `deliverTo`（受け取る前に閉じられたら `kept`）
- 外に出したウィンドウが何を見せているかは行き先に入れず、`setShowing` でメインに届ける。見分けは `showingKeyOf`（種類を足したら `tabOfItem` にも）
- `RelatedWindowPage`・`RelatedSidebar`・`relatedSurface.ts`・`relatedModel.ts`: 中身・一覧・タブの欄・計算
- 消えた（タスク・プロジェクト）ときは `relatedEnd`。知らせの届く順に頼らず、いまの値だけで決める。人が消すときは `taskActions.ts` の `deleteTask` が、消す前に全部のウィンドウで確かめる（土台の `prepareLeave`。失敗したら何も捨てない）。プロジェクトを消すときは `projectWindowHeads` を projects の `projectWindows` に登録して、同じく確かめる。
- そのタスクの別ウィンドウを足したら `taskWindowHeads` に足す。知らせは `RelatedGone.tsx`、✕ の確かめは土台の `useCloseCheck`
- コードのタブは `followPlacedFiles`、ノートは `noteMoved` と notes の `closeTrashedNoteTabs` が付いていく

`detail/` と同じ計算・行は `tasks/ui/` の直下と `parts/` に置く（`detail/` がここを読むので、ここから `detail/` は読まない）。
