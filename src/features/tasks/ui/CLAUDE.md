# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」とチャットの中の部品（確かめのカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図

- `TasksViewPage.tsx`: 画面（登録は `projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/`（取り込み待ち `TaskPendingSection`・`TaskImportDialog`）か 1 件 `detail/`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`: 店・確かめ付きの操作・画面の計算・チャットの右クリック（chatList の `chatMenuActions`）
- `proposal/`: 確かめのカード `ProposalCard`（状態と操作 `useProposalCard`）・ツールの行の下の部品 `ToolCards.tsx`（conversation の `toolRowViews` の `Card`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（状態と操作 `useTaskStart`・始める `startTask.ts`・キー `keys.ts`）
- `settings/`: ⚙ の「タスクの頼み方」（節は `settingsSections.ts`）
- `chatTaskSource.ts`・`noteTasks.ts`: chatList の `chatTaskSources`（タスク別）・notes の `noteTaskSources`（ノートの一覧のバッジ・探し直し）

## 決まり

- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。
- 確かめのカードは 3 か所で同じ部品: チャットの propose_task の行の下（結果の確かめ ID から読む。閉じても出し済めば結果の 1 行。消すと「もうありません」）・1 件の画面（押されていないもの）・受け箱の行の下（確かめ待ちがあるときだけ読む）。
- 押した・しないの応答は `putTaskProposal` で入れる（知らせを待たず全部のカードを直す）。押されていない確かめは知らせ tasks で取り直す。
- 共通のチャットの確かめはプロジェクトを指さずに読み、押せばそのプロジェクトへ送る（行の下は番号の前に名前）。
- 取消の理由の欄は AI の下書き入りで空なら押せない。済の確かめにはチェックのないステップの数を添え、待つ間は 1 件の画面の「済にしますか？」を重ねない。
- 済・取消の確かめと人のダイアログには「つないだチャットもアーカイブする」（初めは外す。コアが作業中を除く）と、タスクのチャットのワークツリーが残れば［ワークツリーを消す…］（worktrees の `confirmRemoveWorktree`。ダイアログはチェックで変えたあと。`taskStateModel.ts`）を添える。
- 参考資料: ほかのプロジェクトのタスクは番号の前に名前（押すとそこで開く）。見つからない先は押せない。落として足す（一覧の行も。`useRefDrop`・`refDropModel.ts`）。
- タスク別のまとまりへ落としたチャットは `chatTaskSource.ts` でつなぐ・外す。2 件以上はつなぎ替えがあれば 1 回だけ確かめ（`chatDropModel.ts`）外すのは確かめない。
- 頼む先は直につないだチャット（既定は最新）か新しいチャット（コアの new-chat がつなぐ）。いまあるチャットは新しいワークツリーなら workplaceMove の `moveChatWorkplace` で先に移し（やめたら送らない）、実行待ちを実行中へ移し送信待ちつきで送る。作業場所は「実行する」で Git があるときだけ選べる。
- 受け箱の行は AI が入れたらバッジ、説明に記録。
- 取り込み待ちは行のボタンなら名前が変わる（印・チャット）ときだけ、［まとめて取り込む］はいつも確かめる。
- link_chat の行の下は「0063 につなぎました［外す］」（つながる間だけ外せる。移った・外れたら添える）。カードと行はスマホに出さない（行の文だけ）。

## 落とし穴

- テスト: `**/*Model.test.ts`・ルートは `core/routes.*.test.ts`。
