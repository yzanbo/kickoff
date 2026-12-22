# タスクの片付け（`tasks/core/closing`）

つないだチャットのアーカイブと、チャットが使っているワークツリー・ブランチを消すこと。形と文は `@shared/tasks/closing.ts`、画面は `tasks/ui/closing/`。受け入れ: `TSK-060`。

## 地図
- `plan.ts`: 計画 `ClosingPlan`（何が残っているか）。ワークツリーは worktrees の `removal` を `provideWorktrees` でつなぐ（ないテストでは、ワークツリーなしとして動く）
- `run.ts`: 手順。`closingModel.ts`: 知らせの印・戻す先・使い方ごとの違い（`CLOSING_RULES`）・出し直す理由
- `jobs.ts`: 途中のタスクと前回の結果（メモリだけ）

## 決まり
- 使い方（完了にする・取消にする・知らせの［片付ける］）の違いは `CLOSING_RULES` の表に並べ、手順の中で状態を見て枝分かれさせない。
- 順番: 途中にする → 印 `holdWorkplace` → 失うものを調べ直す → 再開を取り消す（取消は先に状態を移す） → 消す → しまう → 状態を移す → 印を外す。印を付けるチャットを集めてから付けるまで、待ちを挟まない。
- 見せたもの（`ClosingPick` の `branch`・`seen`）から変わっていれば、何も変えずに新しい計画を返す（`changed`）。数えられないものは 0 件とみなさず、消さない。一緒に消すブランチは、まとめて除いて数える。
- 1 つ失敗しても残りは続け、できなかったことを返す（`partial`）。失敗があれば、しまわず、状態も移さない。印はどう終わっても外す。
- 途中のタスクは、状態・チャットのつながり・削除を `jobs.refuse` で断る。タスクを変える入口を足したら、そこでも呼ぶ。
- 待っている再開（`runner.waitsToResume`）は、取消に着いたときと、使っていたワークツリーを消せたあとに `dropWaiting` で取り消す（指示は止めた送信待ちに残す）。残すと、消したワークツリーの作業を、あとから本体で始めてしまう。消せなかったときは、ほかのタスクの再開を残す。
- 知らせの印（時刻とそのチャット）は `moveInTx` が移すたびに決め直す（`closingMarkOnMove`）。人の undo は、レビュー中からと、知らせの戻す先へだけ（`refuseUndo`。青へはそのチャットか子孫の作業中は断る）。

## 変えるとき
- 片付けられるものを足す: `ClosingItem`・`ClosingPick` に `kind` を足し、`plan.ts` で集め、`run.ts` で調べ直して消し、`ui/closing/closingModel.ts` で選ばせる。
- テスト: `closingModel`・`routes.cleanup`（チャットだけ）・`app/core/scenarios/taskClosing`（本物のワークツリー）。
