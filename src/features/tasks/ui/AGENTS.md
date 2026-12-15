# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」とチャット内の部品（確かめカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図
- `TasksViewPage.tsx`: 画面（`projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/` か 1 件 `detail/`。自動切替 `useTaskChatFollow.ts`・`taskFollowModel.ts`。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・チャット右クリック（`chatMenuActions`。タブ除く）・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`（`toolRowViews`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（`useTaskStart`・`startTask.ts`）。確認待ちは `TaskReviewFile`
- `detail/TaskSteps.tsx`: いまの回の 2 リスト（`useTaskSteps`・書きかけ `stepDrafts.ts`）と前の回（`taskStepsModel.ts`）
- `settings/`: ⚙「タスクの頼み方」（`settingsSections.ts`）。`chatTaskSource.ts`・`noteTasks.ts`: タスク別・ノート連携

## 決まり
- 開いている番号はツールパネル・右の欄・別ウィンドウで別に覚える。応答の 1 件は `putTaskDetail` で一覧にも反映。欄はファイル・参考資料・チャット・ステップ・記録の順。
- ツールパネル（別ウィンドウも）で同一プロジェクトのタスク詳細を表示中、中央・右の欄のチャット表示選択が変わると既存紐づき（引き継ぎ含む）の別タスク詳細へ自動切替する。一覧・閉パネル・他画面・右の欄・画面別ウィンドウは維持し、読込完了前の手動選択を優先。
- 実行・レビューのステップ追加欄に書きかけがあるときはチャットを先に表示し、保存・破棄・キャンセルで確認（編集中・切替先番号を表示）。保存成功で切替、失敗入力は残す。再移動で古い確認を閉じ、古い回答の適用・二重追加を防ぐ。
- 候補・ファイル・参考資料のノートは資料のウィンドウへ（`openNoteFrom`）。「チャット」の「＋」と一覧右クリックの「新しいチャット」は `openTaskChat`（空下書き、送信で直結・状態不変）、🔗 は `ChatLinkButton`。
- 確かめカードは 3 か所共通（propose_task / create_task 行・1 件画面・候補行）。押した応答は `putTaskProposal` で反映し、未押下は tasks で再取得。共通チャットの確かめはプロジェクト未指定で読む。
- 実行待ち・完了は確認（完了は残ステップ数を添える）。取消の理由欄は AI 下書き入り・空は不可。完了・取消に「つないだチャットもアーカイブする」（初期オフ）と［ワークツリーを消す…］。
- 参考資料: 他プロジェクトのタスクは番号前に名前。ない先は押せない。ドロップ追加（一覧行も `useRefDrop`）。タスク別へ落としたチャットは `chatTaskSource.ts` でつなぐ・外す（つなぎ替え確認）。
- 頼む先は直結チャット（既定最新）か新規チャット。新ワークツリーへは先に `moveChatWorkplace`。作業場所を選べるのは「実行する」（Git あり）と新チャットのレビュー（`taskWorktreeOf`）。名前は押下時のみ AI に聞く（`branchAskProviderOf`）。
- 一覧は取り込み待ち・「タスク候補」・「タスク」（状態小見出し）。左端はチャット状態の点、確かめは右ベル。候補・フォルダ行は空でも出し右端に「＋」（AI 候補はバッジ）。行を状態小見出しへドロップで遷移（`stateDropModel.ts`・`moveTaskState`）。
- 取り込み待ちは行ボタンなら改名時のみ、［まとめて取り込む］は常に確認。link_chat の行の下は「0063 につなぎました［外す］」（スマホは文のみ）。
