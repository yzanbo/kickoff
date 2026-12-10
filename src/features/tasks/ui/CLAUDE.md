# タスクの画面（`features/tasks/ui`）

ツールパネル・右の欄の「タスク」と、チャットの中のタスクの部品（確かめのカード・つないだ行・右クリック）。受け入れ: `docs/features.md` の `TSK-`。

## 地図

- `TasksViewPage.tsx`: 画面（登録は `projectViews.ts`・開く先 `task` は `openTargets.ts`）。一覧 `list/` か 1 件 `detail/`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`: 店・確かめ付きの操作・画面の計算・チャットの右クリック（chatList の `chatMenuActions`）
- `proposal/`: 確かめのカード `ProposalCard`（状態と操作 `useProposalCard`・計算 `proposalModel.ts`）・ツールの行の下の部品 `ToolCards.tsx`（conversation の `toolRowViews` の `Card`。登録は `contributes.ts`）
- `detail/TaskStartButton.tsx`: 頼むボタンとポップオーバー（状態と操作 `useTaskStart`・計算 `taskStartModel.ts`・始める `startTask.ts`・キー `keys.ts`）
- `settings/`: ⚙ の「タスクの頼み方」（節は `settingsSections.ts`）
- `chatTaskSource.ts`・`noteTasks.ts`: chatList の `chatTaskSources`（タスク別）・notes の `noteTaskSources`（ノートの一覧のバッジ・探し直し）

## 決まり

- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。
- 確かめのカードは 1 つの部品を 3 か所で使う: チャットの propose_task の行の下（結果の確かめ ID から読む。閉じていても出し、済めば結果の 1 行）・1 件の画面（まだ押されていないもの）・受け箱の候補の行の下（確かめ待ちの候補があるときだけ読む）。
- 押した・しないの応答は `putTaskProposal` で入れる（知らせを待たずに全部のカードを直す）。まだ押されていない確かめは知らせ tasks で取り直す（済んだものは変わらない）。
- 共通のチャットはほかのプロジェクトにも確かめを出すので、1 つの確かめはプロジェクトを指さずに読み、押せば確かめのプロジェクトへ送る。
- 取消の理由の欄は AI の下書き入りで、空なら押せない。済の確かめにはチェックのないステップの数を添え、待つ間は 1 件の画面の「済にしますか？」を重ねない。
- 済・取消の確かめには「つないだチャットもアーカイブする」（初めは外す。コアが作業中を除いてアーカイブ）と、タスクのチャットのワークツリーが残っていれば［ワークツリーを消す…］（worktrees の `confirmRemoveWorktree`）を添える。
- 人の済・取消のダイアログも同じ 2 つを添える（ワークツリーはチェックで、変えたあとにいつものダイアログ。計算は `taskStateModel.ts` の `closing*`）。
- タスク別のまとまりへ落としたチャットは `chatTaskSource.ts` でつなぐ・外す。2 件以上はつなぎ替えがあれば 1 回だけ確かめ（`chatDropModel.ts`）、外すのは確かめない。
- 頼む先は直につないだチャット（既定はいちばん最近）か新しいチャット（コアの new-chat がつなぐ）。いまあるチャットは、新しいワークツリーなら workplaceMove の `moveChatWorkplace` で先に移し（やめたら送らない）、実行待ちを実行中へ移してから送信待ちつきで送る。作業場所は「実行する」で Git があるときだけ選べる（ブランチは `task/0063`。使っていれば `-2`…）。
- link_chat の行の下は「0063 につなぎました［外す］」（つながっている間だけ外せる。移った・外れたらそう添える）。カードと行はスマホに出さない（行の文だけ）。

## 落とし穴

- テスト: `**/*Model.test.ts`（確かめは `proposal/proposalModel.test.ts`）・ルートは `core/routes.proposals.test.ts`・`core/routes.start.test.ts`。
