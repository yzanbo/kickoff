# タスクの片付け（`tasks/core/closing`）

つないだチャットのアーカイブと、タスクで使ったワークツリー・ブランチを消すこと。形と文は `@shared/tasks/closing.ts`、画面は `tasks/ui/closing/`。受け入れ: `TSK-060`・`CODE-059`・`CODE-060`。

## 地図
- `plan.ts`: 計画 `ClosingPlan`（何が残っているか）。消す所は worktrees の `removal`（形は `source.ts`。つながなければ、ワークツリーなしとして動く）
- `leftoversModel.ts`: 残ったものを選ぶ決まり（材料は `leftovers.ts`）。`remoteChecks.ts`: GitHub 側の様子。細かい決まりは `docs/worktrees.md`
- `run.ts`: 手順。`closingModel.ts`: 知らせの印・戻す先・使い方ごとの違い（`CLOSING_RULES`）・出し直す理由
- `jobs.ts`: 途中のタスク（終了時は `lingering` で待つ）と知らせに出す前回の結果（メモリだけ）

## 決まり
- 使い方（完了にする・取消にする・［片付ける］）の違いは `CLOSING_RULES` の表に並べ、手順の中で枝分かれさせない。
- 順番: 途中にする → 印 `holdWorkplace` → 失うものを調べ直す → 再開を取り消す（取消は先に状態を移す） → 消す → しまう → 状態を移す → 印を外す。印を付けるチャットを集めて付けるまで、待ちを挟まない。
- 見せたもの（`ClosingPick` の `branch`・`folder`・`seen`）と違えば、何も変えずに新しい計画を返す（`changed`）。消す直前にも比べる。数えられないものは消さない。一緒に消すブランチと GitHub の答え（`counted`）は、計画の取り直しでも同じものを除いて数える。
- 1 つ失敗しても残りは続け、できなかったことを返す（`partial`）。失敗があれば、しまわず、状態も移さない。作業中で残したチャット（`kept_chats`）は失敗と分けて返し、取消のほかでは済んだことにもしない。印は必ず外す。
- 中身のある結果（`hasClosingContent`）は、`end` の前にタスクの記録へ残す（書けなくても必ず終わらせる）。片付けの外で取り消した再開は `stateEdits` が残す。
- 途中のタスクは、状態・チャットのつながり・削除を `jobs.refuse` で断る。タスクを変える入口を足したら、そこでも呼ぶ。
- 待っている再開（`runner.waitsToResume`）は、取消に着いたとき・完了にするときと［片付ける］の始め・使っていたワークツリーを消せたあとに `dropWaiting` で取り消す（指示は止めた送信待ちに残す）。残すと、消した場所の作業を、あとから本体で始めてしまう。消せなかったときは、ほかのタスクの再開を残す。
- 完了へ入れるのは、完了確認からの片付けの最後だけ（`doneEntryBlockReason`。前に確かめた完了へ戻す「取消の undo」と「レビューの中断」は通す）。AI は頼まれても完了確認で止まる。道は `DoneEntry` に足す。
- 知らせは、完了確認なら印がなくても出し（人が移したものも完了にできるように）、完了・取消は印のある間だけ（`showsClosing`。完了の印は前の Kickoff のもの）。印（時刻とそのチャット）は `moveInTx` が移すたびに決め直す（`closingMarkOnMove`）。
- 人の undo は、レビュー中からと、知らせの戻す先へだけ（`refuseUndo`。青へはそのチャットか子孫の作業中は断る）。完了確認の戻す先は `doneCheckBackOf`。

## 変えるとき
- 片付けられるものを足す: `ClosingItem`・`ClosingPick` に `kind` を足し、`plan.ts` で集め、`run.ts` で調べ直して消し、`ui/closing/closingModel.ts` で選ばせる。
- テスト: `closingModel`・`run`（消す所は偽物）・`routes.cleanup`・筋書き `taskClosing`・`taskLeftovers`・`taskRemoteBranches`（本物のワークツリー）。
