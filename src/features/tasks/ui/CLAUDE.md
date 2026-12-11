# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」とチャットの中の部品（確かめのカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図

- `TasksViewPage.tsx`: 画面（登録は `projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/` か 1 件 `detail/`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・確かめ付きの操作・計算・チャットの右クリック（`chatMenuActions`。タブは除く）・小さな部品
- `proposal/`: 確かめのカード `ProposalCard`・ツールの行の下の部品 `ToolCards.tsx`（conversation の `toolRowViews` の `Card`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（`useTaskStart`・`startTask.ts`）。確認待ちはレビューのファイルの行 `TaskReviewFile`
- `detail/TaskSteps.tsx`: いまの回の 2 つのリスト（`useTaskSteps`）とたたんだ前の回（`taskStepsModel.ts`）
- `settings/`: ⚙ の「タスクの頼み方」（`settingsSections.ts`）
- `chatTaskSource.ts`・`noteTasks.ts`: chatList の `chatTaskSources`（タスク別）・notes の `noteTaskSources`

## 決まり

- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。欄はファイル・参考資料・チャット・ステップ・記録の順。
- 「チャット」の欄の「＋」と一覧の行の右クリックの「新しいチャット」は `openTaskChat`（空の下書き。送るとルートの `task_number` でつながる。状態は移さない）、🔗 は `ChatLinkButton`。
- 確かめのカードは 3 か所で同じ部品: チャットの propose_task・create_task の行の下（結果の確かめ ID から）・1 件の画面・候補の行の下（押されていないもの）。
- 押した応答は `putTaskProposal` で入れる（全カードを直す）。押されていない確かめは知らせ tasks で取り直す。
- 共通のチャットの確かめはプロジェクトを指さずに読み、押せばそこへ送る。
- 実行待ち・完了は確かめる（完了は残りのステップ数を添える）。取消の理由の欄は AI の下書き入り・空なら押せない。
- 完了・取消の確かめに「つないだチャットもアーカイブする」（初めは外す）と［ワークツリーを消す…］（`confirmRemoveWorktree`）。
- 参考資料: ほかのプロジェクトのタスクは番号の前に名前。ない先は押せない。落として足す（一覧の行も。`useRefDrop`）。
- タスク別のまとまりへ落としたチャットは `chatTaskSource.ts` でつなぐ・外す（つなぎ替えは 1 回確かめる）。
- 頼む先は直につないだチャット（既定は最新）か新しいチャット（new-chat がつなぐ）。新しいワークツリーは先に `moveChatWorkplace` で移す。作業場所を選べるのは「実行する」で Git があるときと、新しいチャットのレビューで実行したワークツリー（`taskWorktreeOf`）。その名前は押したときだけ AI に聞く（`branchAskProviderOf`）。
- 一覧は取り込み待ち・「タスク候補」・「タスク」（状態の小見出し）。タスクの行の左端はチャットの状態の点（ない行も空ける）、確かめは右のベル。候補とフォルダの行は空でも出し、右端に「＋」。
- タスクの行は状態の小見出しへ落として移す（`stateDropModel.ts`。メニューと同じ `moveTaskState`）。
- AI が入れた候補の行はバッジ。
- 取り込み待ちは行のボタンなら名前が変わるときだけ、［まとめて取り込む］はいつも確かめる。
- link_chat の行の下は「0063 につなぎました［外す］」。スマホは行の文だけ。

## 落とし穴

- テスト: `**/*Model.test.ts`・ルートは `core/routes.*.test.ts`。
