# タスクのコア（AI のツール・添える文脈・ステップのリスト・レビューの回）

AI がタスクとタスク候補を扱うツール（kickoff_chat の 8 つ）と指示に添える文脈。受け入れ: `TSK-023`・`TSK-037`・`TSK-051`・`TSK-055`・`TSK-056`・`TSK-057`・`TSK-058`・`TSK-059`・`TSK-060`。

## 地図
- `tools.ts`: ツールの組（order 65）と使い方の文（共通のチャットには足す）。名前・種類・表示の文は `@shared/tasks/tools.ts`
- `aiTaskBase.ts`: `toolTarget`・`approveTaskWrite`・つながりの文。中身は `aiTaskReads.ts`・`aiTaskWrites.ts`・`aiTaskFindings.ts`・`aiTaskGitHub.ts`・`aiTaskProposals.ts`
- `aiView.ts`: AI に見せる形。文は純粋な `aiText.ts`・`aiReviewText.ts`・`aiGitHubText.ts`
- `turnParts.ts`: 指示に添える文脈（order 65）。`turnNotes.ts`: 人の番へ移したことを通知へ（`addTurnNote`）
- `githubStates.ts`: GitHub 紐づけの状態（github の `lookupItems` に聞く。組み立てが両方を作ったときだけ `provideGitHub` でつなぐ）
- `stepLists.ts`・`stepListModel.ts`・`stepEdits.ts`・`db/steps.ts`: ステップのリストと完了条件
- `reviewEdits.ts`・`reviewRoundModel.ts`・`reviewSnapshot.ts`・`viewpointEdits.ts`・`aiTaskReviews.ts`: レビューの回と観点
- `findingEdits.ts`・`findingModel.ts`・`fixTargets.ts`・`db/fixRecords.ts`: 指摘のチップ・答え・☑ と修正の記録
- `cleanup.ts`・`cleanupModel.ts`: 片付けの知らせ（印・戻す先・［片付ける］・×）

## 決まり
- どれも聞かずに使わせ、記録は `ai`。作る・改名・取消理由・候補のゴミ箱・フォルダ操作は頼まれたときだけ。
- 状態は `edit_task` の `state` でどこへでも聞かずに移す（完了・取消も。終えたら `nextStateOf` の先へ）。実装・直しへ入ると同プロのチャットの作業場所を記録（`aiImplWorkplaceOf`。直なら確かめられる記録は残す）。
- ロック中の外の AI（`underWorker` でない）の移し・作業の書き込み（`isWorkWrite`）は `aiLockRefusal` で断り、外れていれば `claimWorker` で入れ替える。
- 片付けの知らせ: AI が完了・取消へ入ると `moveInTx` が印（時刻とそのチャット）を付け、ほかの移しで消す（`cleanupMarkOnMove`）。要約は `service.cleanupOf`、`lockWatch` も見る。人の undo はレビュー中からと、知らせの戻す先へだけ（`refuseUndo`。青へはそのチャットか子孫の作業中は断る）。
- 止まった作業（`stoppedWork.ts`）: 青で作業を頼まれたチャットが替わる・人か外の AI が青から移すと、前のチャットと子孫の分を消す（`chatsToCancel`）。残すのは頼まれる前に始まり、印（AI が青へ移した・作業の書き込み。`db/workChains.ts`）のない一続きの作業だけ（AI が作った子・孫は作った側に従う）。人が移したら次の実行に一度 `movedWhileStoppedNote`（`chatsToNote`）。
- 指摘は `edit_task` の `add_finding`（チップと問い。AI に任せてよいなら ☑）・`update_finding`・`answer_finding`（「直さない」はすぐ見送り）・`select_findings`（範囲の ☑ だけ）。AI の見送りは頼まれたときだけ。☑ は未対応だけ（戻すときは `reopenEffectOf`）。修正の状態へ入ると `enterFixing` が ☑（0 件なら付け、付けられなければ断る）と修正の記録をそろえる。
- GitHub の紐づけは `edit_task` の `add_github`（URL か「#番号」）・`remove_github`。作った PR・Issue は聞かずに紐づけ、ほかは頼まれたときだけ。承認の前に `prepare` で確かめる。
- つなぎ替え・候補の完了/取消だけ `propose_task` で確かめを出し（`proposalApplies`。ほかの種類は押すと済み）、結果に `proposalMark` を書く。
- `listOnEnter`: ステップ作成ではその種類の最新にチェックがなければ使い、あれば次を作る。実装中・修正中では続きを確定し、印がなければ最下行へ（修正中へ直に入ると、終えたレビュー後の直し）。選んだリストがいまのリスト（`used_at`）。
- 足す行は印の上へ（`add_step` の `goal` は最下行に印を付け、`set_goal` は印だけ移す）。AI は ☑ の行を直す・消す・外すを断る（`aiStepBlock`。人はいつでも）。観点も同じ（`aiViewpointBlock`。`write_viewpoints` は ☐ だけ書き直す）。
- 回は AI が始めたときに始める（`onStart`・レビュー中へ移す（実装後は呼んだチャットの作業場所を記録）・書き込みの `ensure`）。中断中の回は見ていたもの（`reviewSnapshot`）が同じなら続き、違えば閉じて新しい回（`beginPlanOf`。進行中は比べない）。抜けるのは確認へ終えるか中断して戻すだけ（人 `reviewExitBlockReason`・AI `reviewLeaveOf`。AI はほかへは中断して戻してから、人の undo は確認へ戻しても中断）。
- つなぐ・外すのは呼んだ親のないチャットだけ（接続済みは `relink_chat`）。共通チャットは `project`・`ref_project` で他プロジェクトも指し、`approveAiWrite` で承認を聞く。
- AI に見せないノート（`hiddenDirs`）は文脈に出さず、参照追加も断る。一覧は既定で完了・取消を省く。
- 文脈は `standingContext`（無くなったら `TASK_CONTEXT_GONE`）、押した結果は一度だけ `turnContext`（伝えた ID は `afterTurn` で覚え、`onForget` で捨てる）。
- GitHub の状態はメモリだけ（アカウント・ホスト・リポジトリ・番号ごと）。待つのは送るたび 2 秒・`read_task` と詳細画面 10 秒（間に合わなければ前の答え）。聞いている途中は聞き直さず、つながらなかったアカウント・ホストだけ 5 分待たない（裏は 1 分に 1 回）。失敗は投げず、文脈の行に理由と時刻を入れない（同じ文なら添え直さない。理由は `read_task` だけ）。

## 落とし穴
- ツールを変えたら `app/core/net/mcpTools.test.ts` を `--update` で直す。
- テスト: `tools*`・`routes.*`・`aiText`・`aiGitHubText`・`githubStates`・`turnParts`・`turnNotes`・`paletteItems`・`stepListModel`・`backupSteps`・`reviewRoundModel`・`reviewSnapshot`・`findingModel`・`lockModel`・`workerModel`・`stoppedWorkModel`・`cleanupModel`。
