# タスクの画面（`features/tasks/ui`）

ツールパネルの「タスク」とチャット内部品（確かめカード・つないだ行・右クリック）。受け入れ: `docs/features/tsk.md`。

## 地図
- `TasksViewPage.tsx`: 一覧 `list/` か 1 件 `detail/`（`projectViews.ts`・`openTargets.ts`・`useTaskChatFollow.ts`・`taskFollowModel.ts`）。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `headerTasks/`: 見出しのボタンで開く一覧
- `related/`: タスク関連ウィンドウ
- `detail/TaskStartButton.tsx`・`TaskStartFrame.tsx`・`reviewTargetModel.ts`: 頼むボタン（`useTaskStart`・`startTask.ts`。移して送るのはコアの `start-chat` など）・枠・レビュー先候補
- `detail/BranchNameField.tsx`・`BranchSuggestPanel.tsx`・`useBranchSuggest.ts`・`branchSuggestModel.ts`: 接頭辞（8 候補＋「なし」と AI 編集可否）・1 プッシュ実効設定・［∨］詳細
- `detail/TaskChatAiField.tsx`・`useTaskChatAiOptions.ts`・`taskChatAiModel.ts`・`DetailsToggle.tsx`: 頼むチャットの AI
- `detail/TaskSteps.tsx`・`StepTextEditor.tsx`: ステップのリスト（いまのリストだけ開く・完了条件は `goal`。`useTaskSteps`・`addDrafts.ts`・`taskStepsModel.ts`・`taskFoldKeys.ts`）
- `detail/TaskReviews.tsx`・`TaskReviewRound.tsx`・`ReviewViewpoints.tsx`・`TaskFindingRow.tsx`・`TaskReviewFixButton.tsx`: レビューごと（部分・観点・指摘・☑・答え）・直す（`useTaskReviewFix.ts`・`taskReviewsModel.ts`）
- `detail/TaskNotices.tsx`・`taskNoticesModel.ts`・`TaskReviewFile.tsx`・`TaskCleanupNotice.tsx`・`taskCleanupModel.ts`: 知らせ（全部済んだ・レビュー確認・片付け）
- `detail/TaskGitHubLinks.tsx`・`settings/`: GitHub 紐づけ（行 `TaskGitHubLinkRow.tsx`）・⚙「タスク」節（接頭辞＋ 6 種の頼み方。共通は接頭辞非表示。いまない言葉の知らせ `StalePromptNote` はポップオーバーも使う）。`chatTaskSource.ts`・`noteTasks.ts`: 連携

## 決まり
- 片付けの知らせ・ロック中の画面・頼む先・ポップオーバー（頼むチャットの AI・ブランチの左端も）は `docs/tasks.md` の「画面」（変えたら同じコミットで直す）。
- ステップ・レビューの観点を足す欄の書きかけはタスクと欄ごとに保存し、切り替えの確かめは出さない。
- 保存に失敗した文は同じウィンドウの欄に残して知らせる。保存・移動・消去には同じロックを使う。
- 開いた番号はツールパネルと別ウィンドウで別保存。
- 削除済みのタスクは別ウィンドウでも詳細を閉じ、書きかけを消す。プロジェクト削除では ⚙ の書きかけも消す。最初のリストは送信後に引き継ぐ。
- ステップ・レビュー指摘・GitHub の欄・回・リスト・行は `useFold` で独立保存（親を閉じて戻しても子を復元）。
- ツールパネル表示中の同一プロジェクトでチャット切替時は別タスク詳細へ自動切替。
- 1 件の画面の中は `useOpen()` で開く（候補のノートは資料のウィンドウ）。ロック中のチャットは `openLockChat`。
- 「チャット」の「＋」は `openTaskChat`（送信で直結・状態不変）、🔗 は `ChatLinkButton`（子チャットは 🔗・×・右クリックに出さない）。
- 確かめカードは 3 か所共通。押せるのはつなぎ替え・候補の完了/取消だけ（`isPressable`。ほかは押せない「済み」）。
- 参考資料はドロップ可。GitHub 紐づけの状態は `github-states`（欄を開いた・戻った・紐づけ変更で聞き直す）。連携先と同じでいま聞けたものは `githubItem`、他は `LinkOpener`。一覧行は状態の見出しへ落として移す。
