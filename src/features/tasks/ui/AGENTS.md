# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」とチャット内の部品（確かめカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図
- `TasksViewPage.tsx`: 画面（`projectViews.ts`・`openTargets.ts`）。一覧 `list/` か 1 件 `detail/`。自動切替 `useTaskChatFollow.ts`・`taskFollowModel.ts`。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・チャット右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（`useTaskStart`・`startTask.ts`）。確認待ちの案内は `TaskReviewFile`
- `detail/TaskSteps.tsx`・`StepTextEditor.tsx`: 実装ステップ（複数行編集含む）とレビューの観点（`useTaskSteps`・`stepDrafts.ts`・`taskStepsModel.ts`）。開閉キーは `taskFoldKeys.ts`
- `detail/TaskReviews.tsx`・`TaskFindingRow.tsx`・`TaskReviewFixButton.tsx`: レビュー回数・履歴・指摘・修正対象選択と修正開始・過去のレビュー資料（`taskReviewsModel.ts`）
- `detail/TaskGitHubLinks.tsx`: 複数の GitHub PR・Issue 紐づけ欄（`taskGitHubModel.ts`）
- `settings/`: ⚙「タスクの頼み方」（5 種類）。`chatTaskSource.ts`・`noteTasks.ts`: タスク別・ノート連携

## 決まり
- 開いている番号はパネル・右の欄・別ウィンドウで別に覚える。欄はファイル・GitHub・参考資料・チャット・ステップ・レビュー指摘・記録の順。
- ステップ・レビュー指摘・GitHub の各欄、実装/レビューの回、リスト、各行は `useFold` で独立保存する（親を閉じて戻しても子の開閉を復元）。
- ツールパネル表示中の同一プロジェクトでチャット選択が変わると別タスク詳細へ自動切替する。ステップ追加欄に書きかけがあるときは保存・破棄・キャンセルの 3 択で確認する。
- 候補・ファイル・参考資料のノートは資料のウィンドウへ（`openNoteFrom`）。「チャット」の「＋」は `openTaskChat`（送信で直結・状態不変）、🔗 は `ChatLinkButton`。
- 確かめカードは 3 か所共通。実行待ち・完了は確認（`doneBlockReason` で修正後の直接完了・未対応指摘ありを無効化）。取消は理由必須。完了・取消にチャットアーカイブとワークツリー削除を添える。
- 参考資料はドロップ追加可。GitHub 紐づけは連携先一致かつ接続可なら `githubItem`、それ以外は `LinkOpener` で保存 URL を開く。
- 頼む先は直結チャットか新規チャット。レビュー指摘修正はレビュー時の作業場所を既定とし、使えない・不明なら利用者が選ぶ。一覧行は状態小見出しへドロップで遷移する。
