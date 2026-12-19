# タスクの画面（`features/tasks/ui`）

ツールパネルの「タスク」とチャット内部品（確かめカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図
- `TasksViewPage.tsx`: 一覧 `list/` か 1 件 `detail/`（`projectViews.ts`・`openTargets.ts`・`useTaskChatFollow.ts`・`taskFollowModel.ts`）。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `detail/TaskStartButton.tsx`・`TaskStartFrame.tsx`・`reviewTargetModel.ts`: 頼むボタン（`useTaskStart`・`startTask.ts`。移して送るのはコアの `start-chat` など）・枠・レビュー先候補
- `detail/BranchNameField.tsx`・`BranchSuggestPanel.tsx`・`useBranchSuggest.ts`・`branchSuggestModel.ts`: 接頭辞（8 候補＋「なし」と AI 編集可否）・1 プッシュ実効設定・［∨］詳細
- `detail/TaskChatAiField.tsx`・`useTaskChatAiOptions.ts`・`taskChatAiModel.ts`・`DetailsToggle.tsx`: 頼むチャットの AI
- `detail/TaskSteps.tsx`・`StepTextEditor.tsx`: ステップのリスト（いまのリストだけ開く・完了条件は `goal`。`useTaskSteps`・`stepDrafts.ts`・`taskStepsModel.ts`・`taskFoldKeys.ts`）
- `detail/TaskReviews.tsx`・`TaskReviewRound.tsx`・`ReviewViewpoints.tsx`・`TaskFindingRow.tsx`・`TaskReviewFixButton.tsx`: レビューごと（部分・観点・指摘・☑・答え）・直す（`useTaskReviewFix.ts`・`taskReviewsModel.ts`）
- `detail/TaskNotices.tsx`・`taskNoticesModel.ts`・`TaskReviewFile.tsx`・`TaskCleanupNotice.tsx`・`taskCleanupModel.ts`: 知らせ（全部済んだ・レビュー確認・片付け）
- `detail/TaskGitHubLinks.tsx`・`settings/`: GitHub 紐づけ（行 `TaskGitHubLinkRow.tsx`・`taskGitHubModel.ts`）・⚙「タスク」節（接頭辞＋ 6 種の頼み方。共通は接頭辞非表示）。`chatTaskSource.ts`・`noteTasks.ts`: 連携

## 決まり
- 開いた番号はツールパネルと別ウィンドウで別保存。
- ステップ・レビュー指摘・GitHub の欄・回・リスト・行は `useFold` で独立保存（親を閉じて戻しても子を復元）。
- ツールパネル表示中の同一プロジェクトでチャット切替時は別タスク詳細へ自動切替（ステップ書きかけは 3 択確認）。
- ノートは資料ウィンドウへ（`openNoteFrom`）。「チャット」の「＋」は `openTaskChat`（送信で直結・状態不変）、🔗 は `ChatLinkButton`（子チャットは 🔗・×・右クリックに出さない）。
- 確かめカードは 3 か所共通。押せるのはつなぎ替え・候補の完了/取消だけ（`isPressable`。ほかは押せない「済み」）。
- 参考資料はドロップ可。GitHub 紐づけの状態は `github-states`（欄を開いた・戻った・紐づけ変更で聞き直す）。連携先と同じでいま聞けたものは `githubItem`、他は `LinkOpener`。一覧行は状態の見出しへ落として移す。
- 片付けの知らせの選びは人の完了と同じ（`closingChoicesOf`）。［片付ける］のあと選んだワークツリーを `confirmRemoveWorktree` で消し、［完了にしない］は `undo` で移す。
- ロック中（`lock`）は状態のメニューを知らせの文だけにし、ドラッグ・知らせのボタン・［続ける］も止める（文は `@shared/tasks/lock`）。
- 頼む先: 実装後レビューは直結とその子孫で実装場所が同じもの（違えば［実装の作業場所をここにする］、不明なら新規で作業場所を選び記録）、仕様側は直結だけ。初期は `byActive` 最上位（なければ新規）。`checkBusyWorkplace` なし。
- ポップオーバー（直すボタンも）はチャット枠（候補・AI・頼む文。Enter で開始）→作業場所枠（なければ省く）→下固定ボタン。止まるチェックは `canStopAfterSteps`。
- `TaskChatAiField` は権限モード除外、表記「推論の深さ」、ファストモードは `providerCan`＋対応モデル統一で、`toTaskChatOptionsPatch` は `effectiveFastMode` を必ず送る。初めは 1 行に畳み・変えた値に色。開閉と値は開始まで残す。
- ブランチ左端選択は今回限り、［∨］で 1 回設定・プロジェクト既定を変え、待機中の入力や設定変更時は古い応答を破棄する。［∨］の欄は ai の `AskPickFields`・`useAskPick`、指示の欄は変換中の Enter で提案しない。
