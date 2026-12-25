# 1 件の画面（`features/tasks/ui/detail`）

受け入れ: `docs/features/tsk.md`。欄の並びと印の決まり: `docs/task-screen.md`（変えたら同じコミットで直す）。

## 地図
- `TaskDetailView.tsx`: 欄を並べるだけ。開いた先は `TaskOpenScope`（`related/`）が受ける
- `TaskStartButton.tsx`・`TaskStartFrame.tsx`・`reviewTargetModel.ts`: 頼むボタン（`useTaskStart`・`startTask.ts`。移して送るのはコアの `start-chat` など）・組み立て・レビュー先候補
- `placeNoticeModel.ts`・`usePlaceNotice.ts`・`PlaceNotes.tsx`: 作業場所の枠の注意と、変更を持っていくか。`useReturnedDraft.ts`・`ReturnedDraftNotice.tsx`: 予約を取りやめて戻した内容（`docs/task-asking.md`）
- `BranchNameField.tsx`・`BranchSuggestPanel.tsx`・`useBranchSuggest.ts`・`branchSuggestModel.ts`: 接頭辞（8 候補＋「なし」と AI 編集可否）・1 プッシュ実効設定・［∨］詳細
- `TaskChatAiField.tsx`・`useTaskChatAiOptions.ts`・`taskChatAiModel.ts`・`DetailsToggle.tsx`: 頼むチャットの AI
- `sections/`: 「作業の流れ」（枠 `SectionFrame`・並べる `WorkFlow`・左の印と線 `FlowItem`・見出し `WorkSection`・済んだものを畳む `DoneFold`）。中身と見出しは `workFlowModel.ts` が一度に計算し（印と右上の数を同じ値から出すため）、部品は受け取って描く。状態ごとの印・開く欄は `workSectionModel.ts` の表、開閉は `sectionFoldModel.ts`、完了と取消の中身は `closing/closingRecordModel.ts`
- `TaskSteps.tsx`・`StepTextEditor.tsx`: ステップのリスト（`useTaskSteps`・`addDrafts.ts`・`taskStepsModel.ts`）
- `TaskReviewRound.tsx`・`ReviewViewpoints.tsx`・`TaskFindingRow.tsx`・`TaskReviewFixButton.tsx`: レビューの回・指摘・直す
- `next/`: 「次にやること」の枠（`nextActionModel.ts`・`nextActionTexts.ts`・`useCompact`・`FrameHold`）。`TaskNotices.tsx`: フォルダなし・取消の理由
- `TaskGitHubLinks.tsx`: GitHub 紐づけ（行 `TaskGitHubLinkRow.tsx`）

## 決まり
- ステップ・観点を足す欄の書きかけはタスクと欄ごとに保存し、保存に失敗した文は同じウィンドウの欄に残して知らせる。保存・移動・消去には同じロックを使う。
- 欄の開閉は `useSectionFold`（作業の欄は状態が変わると戻る）、中の回・リスト・行は `useFold`。欄の中の入力は `useDraftHold` で書きかけを知らせる（書いている欄を閉じない）。
- 「チャット」の「＋」は `openTaskChat`（送信で直結・状態不変）、🔗 は `ChatLinkButton`（子チャットは 🔗・×・右クリックに出さない）。
- 参考資料はドロップ可。GitHub 紐づけの状態は `github-states`（画面が見えている間だけ。開いた・戻った・紐づけ変更・書いたあと `useGitHubWrites`・CI か衝突が途中の 1 分ごとに聞き直す）。連携先と同じでいま聞けたものは `githubItem`、他は `LinkOpener`。
