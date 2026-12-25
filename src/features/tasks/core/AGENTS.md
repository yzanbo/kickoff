# タスクのコア（AI のツール・添える文脈・ステップのリスト・レビューの回）

AI がタスクとタスク候補を扱うツール（kickoff_chat の 8 つ）と指示に添える文脈。受け入れ: `TSK-023`・`TSK-037`・`TSK-051`・`TSK-055`〜`TSK-060`。

## 地図
- `tools.ts`: ツールの組（order 65）と使い方の文（共通のチャットには足す）。名前・種類・表示の文は `@shared/tasks/tools.ts`
- `aiTaskBase.ts`: `toolTarget`・`approveTaskWrite`・つながりの文。中身は `aiTaskReads.ts`・`aiTaskWrites.ts`（`aiTaskSteps.ts`・`aiTaskRefs.ts`）・`aiTaskFindings.ts`・`aiTaskGitHub.ts`・`aiTaskWaits.ts`・`aiTaskProposals.ts`
- `aiView.ts`: AI に見せる形。文は純粋な `aiText.ts`・`aiReviewText.ts`・`aiGitHubText.ts`・`aiWaitText.ts`
- `turnParts.ts`: 指示に添える文脈（order 65）。`turnNotes.ts`: 終わりの通知に添える行（`addTurnNote`）
- `githubStates.ts`: GitHub 紐づけの状態（github の `lookupItems` に聞く。組み立てが両方を作ったときだけ `provideGitHub` でつなぐ）
- `stepLists.ts`・`stepListModel.ts`・`stepEdits.ts`・`db/steps.ts`: ステップのリストと完了条件
- `reviewEdits.ts`・`reviewRoundModel.ts`・`reviewSnapshot.ts`・`viewpointEdits.ts`・`aiTaskReviews.ts`: レビューの回と観点
- `findingEdits.ts`・`findingModel.ts`・`fixTargets.ts`・`db/fixRecords.ts`: 指摘のチップ・答え・☑・AI が変えられる状態の組（`AI_FINDING_MOVES`）と修正の記録
- `locks.ts`・`lockModel.ts`・`stallModel.ts`・`glance.ts`・`lockWatch.ts`（骨組み `rowWatch.ts`）: ロックと止まり方、その見張り
- `chatProgress.ts`・`progressCounts.ts`・`progressWatch.ts`: 進み（`docs/task-progress.md`）
- `waitEdits.ts`・`waitModel.ts`・`waitRoutes.ts`・`db/waits.ts`: 完了待ち（`docs/task-waits.md`）
- `closing/`: 片付け（`closing/AGENTS.md`）・`branches/`: 使ったブランチの記録（`branches/AGENTS.md`）
- `afterRestore.ts`: DB を控えに戻したあと、DB より新しいタスクの控えを別の名前で写して残す（ゴミ箱の直しより先）

## 決まり
- タスクを削除したら `tasks` の知らせに `deleted` を付け、別ウィンドウに残る詳細も閉じる。
- どれも聞かずに使わせ、記録は `ai`。作る・改名・取消理由・候補のゴミ箱・フォルダ操作は頼まれたときだけ。
- 状態の移し方・ロック・片付けの知らせ・止まった作業・指摘・ステップのリスト・レビューの回・GitHub の状態は `docs/tasks.md` の「コア」。
- GitHub の紐づけは `edit_task` の `add_github`（URL か「#番号」）・`remove_github`。作った PR・Issue は聞かずに紐づけ、ほかは頼まれたときだけ。承認の前に `prepare` で確かめる。
- つなぎ替え・候補の完了/取消だけ `propose_task` で確かめを出し（`proposalApplies`。ほかの種類は押すと済み）、結果に `proposalMark` を書く。
- つなぐ・外すのは呼んだ親のないチャットだけ（接続済みは `relink_chat`）。共通チャットは `project`・`ref_project` で他プロジェクトも指し、`approveAiWrite` で承認を聞く。
- AI に見せないノート（`hiddenDirs`）は文脈に出さず、参照追加も断る。一覧は既定で完了・取消を省く。
- 文脈は `standingContext`（無くなったら `TASK_CONTEXT_GONE`）、押した結果は一度だけ `turnContext`（伝えた ID は `afterTurn` で覚え、`onForget` で捨てる）。

## 落とし穴
- ツールを変えたら `app/core/net/mcpTools.test.ts` を `--update` で直す。
- テスト: `tools*`・`routes.*`・`aiText`・`aiTextTables`・`aiGitHubText`・`githubStates`・`turnParts`・`turnNotes`・`paletteItems`・`stepListModel`・`backupSteps`・`reviewRoundModel`・`reviewSnapshot`・`findingModel`・`lockModel`・`stallModel`・`workerModel`・`stoppedWorkModel`・`closing/`。
