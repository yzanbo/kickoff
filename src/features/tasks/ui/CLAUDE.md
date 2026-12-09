# タスクの画面（`features/tasks/ui`）

ツールパネル・チャットの右の欄の「タスク」と、チャットの中のタスクの部品（確かめのカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図

- `TasksViewPage.tsx`: 画面（登録は `projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/` か 1 件 `detail/`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`: 店・確かめ付きの操作・画面の計算・チャットの右クリック（chatList の `chatMenuActions`）
- `proposal/`: 確かめのカード `ProposalCard`（状態と操作 `useProposalCard`・計算 `proposalModel.ts`）と、チャットのツールの行の下の部品 `ToolCards.tsx`（conversation の `toolRowViews` の `Card`。登録は `contributes.ts`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（状態と操作 `useTaskStart`・計算 `taskStartModel.ts`・始める `startTask.ts`・キー `keys.ts`）
- `settings/`: ⚙ の「タスクの頼み方」（節は `settingsSections.ts`）

## 決まり

- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。1 件のチャットは知らせ chat で直し、入った・出たは取り直す。
- 確かめのカードは 1 つの部品を 3 か所で使う: チャットの propose_task の行の下（結果の確かめ ID から読む。まとまりを閉じていても出し、済んだら結果の 1 行）・1 件の画面（まだ押されていないものだけ）・受け箱の候補の行の下（候補には 1 件の画面がないため。確かめ待ちの候補があるときだけ読む）。
- 押した・しないの応答は `putTaskProposal` で入れる（どの場所のカードも知らせを待たずに直す）。まだ押されていない確かめは知らせ tasks で取り直す（済んだものはもう変わらない）。
- 共通のチャットはほかのプロジェクトにも確かめを出すので、1 つの確かめはプロジェクトを指さずに読み、押すときは確かめのプロジェクトへ送る。
- 取消の理由の欄は AI の下書き入りで、空なら押せない。済の確かめにはチェックのないステップの数を添え、待っている間は 1 件の画面の「済にしますか？」を重ねない。
- 済・取消の確かめには「つないだチャットもアーカイブする」（はじめは外れている。コアが作業中を除いてアーカイブ）と、タスクのチャットが使うワークツリーが残っていれば［ワークツリーを消す…］（worktrees の `confirmRemoveWorktree`）を添える。
- 人の済・取消のダイアログも同じ 2 つを添える（ボタンを置けないので、チェック「続けてワークツリー「…」を消す」で変えたあとにいつものダイアログを出す。選びの計算は `taskStateModel.ts` の `closing*`）。
- 頼む先は直につないだチャット（既定はいちばん最近）か新しいチャット（コアの new-chat がつなぐ）。いまあるチャットは、新しいワークツリーなら workplaceMove の `moveChatWorkplace` で先に移し（やめたら送らない）、実行待ちを実行中へ移してから送信待ちつきで送る（始めている間は始めたときのまま描く）。作業場所は「実行する」で Git があるときだけ選べる（ブランチは `task/0063`。使っていれば `-2`…）。
- link_chat の行の下は「0063 につなぎました［外す］」（いまもつながっていれば人が外せる。ほかへ移った・外れたらそう添える）。カードと行はスマホに出さない（行の文だけ）。

## 落とし穴

- テスト: `**/*Model.test.ts`（確かめは `proposal/proposalModel.test.ts`）・ルートは `core/routes.proposals.test.ts`・`core/routes.start.test.ts`。
