# タスクの画面（`features/tasks/ui`）

受け入れ: `docs/features/tsk.md`。

## 地図
- `TasksViewPage.tsx`: 一覧 `list/` か 1 件 `detail/`（`projectViews.ts`・`openTargets.ts`・`useTaskChatFollow.ts`・`taskFollowModel.ts`）。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `headerTasks/`: 見出しのボタンで開く一覧
- `related/`: タスク関連ウィンドウ
- `detail/TaskStartButton.tsx`・`TaskStartFrame.tsx`・`reviewTargetModel.ts`: 頼むボタン（`useTaskStart`・`startTask.ts`。移して送るのはコアの `start-chat` など）・組み立て・レビュー先候補
- `detail/BranchNameField.tsx`・`BranchSuggestPanel.tsx`・`useBranchSuggest.ts`・`branchSuggestModel.ts`: 接頭辞（8 候補＋「なし」と AI 編集可否）・1 プッシュ実効設定・［∨］詳細
- `detail/TaskChatAiField.tsx`・`useTaskChatAiOptions.ts`・`taskChatAiModel.ts`・`DetailsToggle.tsx`: 頼むチャットの AI
- `detail/sections/`: 作業の欄（見出し `WorkSection`・済んだものを畳む `DoneFold`）。状態ごとの印・開く欄は `workSectionModel.ts` の表、開閉は `sectionFoldModel.ts`
- `detail/TaskSteps.tsx`・`StepTextEditor.tsx`: ステップのリスト（`useTaskSteps`・`addDrafts.ts`・`taskStepsModel.ts`）
- `detail/TaskReviewRound.tsx`・`ReviewViewpoints.tsx`・`TaskFindingRow.tsx`・`TaskReviewFixButton.tsx`: レビューの回・指摘・直す
- `detail/next/`: 「次にやること」の枠（`nextActionModel.ts`・`nextActionTexts.ts`・`useCompact`・`FrameHold`）。`TaskNotices.tsx`: フォルダなし・取消の理由
- `closing/`: 片付けの知らせ・取消のダイアログ・選び
- `detail/TaskGitHubLinks.tsx`・`settings/`: GitHub 紐づけ（行 `TaskGitHubLinkRow.tsx`）・⚙「タスク」節（接頭辞＋ 7 種の頼み方。共通は接頭辞非表示。いまない言葉の知らせ `StalePromptNote` はポップオーバーも使う）。`chatTaskSource.ts`・`noteTasks.ts`: 連携

## 決まり
- 片付けの知らせ・ロック中の画面は `docs/tasks.md` の「画面」、頼む先・ポップオーバーは `docs/task-asking.md`（変えたら同じコミットで直す）。
- ステップ・観点を足す欄の書きかけはタスクと欄ごとに保存し、保存に失敗した文は同じウィンドウの欄に残して知らせる。保存・移動・消去には同じロックを使う。
- 削除済みのタスクは別ウィンドウでも詳細を閉じ、書きかけを消す。プロジェクト削除では ⚙ の書きかけも消す。最初のリストは送信後に引き継ぐ。
- 欄の開閉は `useSectionFold`（作業の欄は状態が変わると戻る）、中の回・リスト・行は `useFold`。欄の中の入力は `useDraftHold` で書きかけを知らせる（書いている欄を閉じない）。
- ツールパネル表示中の同一プロジェクトでチャット切替時は別タスク詳細へ自動切替。
- 1 件の画面の中は `useOpen()` で開く（候補のノートは資料のウィンドウ）。ロック中のチャットは `openLockChat`。
- 「チャット」の「＋」は `openTaskChat`（送信で直結・状態不変）、🔗 は `ChatLinkButton`（子チャットは 🔗・×・右クリックに出さない）。
- 確かめカードは 3 か所共通。押せるのはつなぎ替え・候補の完了/取消だけ（`isPressable`。ほかは押せない「済み」）。
- 参考資料はドロップ可。GitHub 紐づけの状態は `github-states`（画面が見えている間だけ。開いた・戻った・紐づけ変更・書いたあと `useGitHubWrites`・CI か衝突が途中の 1 分ごとに聞き直す）。連携先と同じでいま聞けたものは `githubItem`、他は `LinkOpener`。一覧行は状態の見出しへ落として移す。
