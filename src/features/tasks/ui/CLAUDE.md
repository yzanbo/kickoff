# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」とチャットの中の部品（確かめのカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図

- `TasksViewPage.tsx`: 画面（登録は `projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/`（取り込み待ち `TaskPendingSection`・`TaskImportDialog`）か 1 件 `detail/`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・確かめ付きの操作・画面の計算・チャットの右クリック（chatList の `chatMenuActions`）・小さな部品（「直し」のバッジ）
- `proposal/`: 確かめのカード `ProposalCard`（状態と操作 `useProposalCard`）・ツールの行の下の部品 `ToolCards.tsx`（conversation の `toolRowViews` の `Card`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（`useTaskStart`・始める `startTask.ts`・キー `keys.ts`）。確認待ちはレビューのファイルの行 `TaskReviewFile`
- `detail/TaskSteps.tsx`: いまの回の 2 つのリスト（`useTaskSteps`）とたたんだ前の回（`taskStepsModel.ts`）
- `settings/`: ⚙ の「タスクの頼み方」（節は `settingsSections.ts`）
- `chatTaskSource.ts`・`noteTasks.ts`: chatList の `chatTaskSources`（タスク別）・notes の `noteTaskSources`（ノートの一覧のバッジ・探し直し）

## 決まり

- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。
- 確かめのカードは 3 か所で同じ部品: チャットの propose_task の行の下（結果の確かめ ID から読む。閉じて出し済みなら結果の 1 行）・1 件の画面（押されていないもの）・候補の行の下（押されていない確かめがあるときだけ読む）。
- 押した・しないの応答は `putTaskProposal` で入れる（全カードを直す）。押されていない確かめは知らせ tasks で取り直す。
- 共通のチャットの確かめはプロジェクトを指さずに読み、押せばそのプロジェクトへ送る（行の下は番号の前に名前）。
- 取消の理由の欄は AI の下書き入りで空なら押せない。完了の確かめにはいまの回のチェックのないステップの数を添える。
- 完了・取消の確かめと人のダイアログには「つないだチャットもアーカイブする」（初めは外す。作業中は除く）と、タスクのチャットのワークツリーがあれば［ワークツリーを消す…］（`confirmRemoveWorktree`）を添える。
- 参考資料: ほかのプロジェクトのタスクは番号の前に名前（押すとそこで開く）。見つからない先は押せない。落として足す（一覧の行も。`useRefDrop`）。
- タスク別のまとまりへ落としたチャットは `chatTaskSource.ts` でつなぐ・外す。2 件以上はつなぎ替えがあれば 1 回だけ確かめ、外すのは確かめない。
- 頼む先は直につないだチャット（既定は最新）か新しいチャット（new-chat がつなぐ）。いまあるチャットは新しいワークツリーなら workplaceMove の `moveChatWorkplace` で先に移し、待ちを中へ移し送信待ちつきで送る。作業場所は「実行する」で Git があるときと、新しいチャットのレビューで実行したワークツリー（`taskWorktreeOf`。既定）があるときだけ選べる。
- 候補の行は AI が入れたらバッジ、説明に記録。
- 取り込み待ちは行のボタンなら名前が変わる（印・チャット）ときだけ、［まとめて取り込む］はいつも確かめる。
- link_chat の行の下は「0063 につなぎました［外す］」。カードと行はスマホに出さない（行の文だけ）。

## 落とし穴

- テスト: `**/*Model.test.ts`・ルートは `core/routes.*.test.ts`。
