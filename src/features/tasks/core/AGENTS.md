# タスクのコア（AI のツール・添える文脈・ステップのリスト）

AI がタスクとタスク候補を扱うツール（kickoff_chat の 8 つ）と指示に添える文脈。受け入れ: `TSK-023`・`TSK-037`・`TSK-051`。

## 地図
- `tools.ts`: ツールの組（order 65）と使い方の文（共通のチャットには足す）。名前・種類・表示の文は `@shared/tasks/tools.ts`
- `aiTaskBase.ts`: `toolTarget`・`approveTaskWrite`・つながりの文。中身は `aiTaskReads.ts`・`aiTaskWrites.ts`・`aiTaskFindings.ts`・`aiTaskGitHub.ts`・`aiTaskProposals.ts`
- `aiView.ts`: AI に見せる形（見せないノートを除く・参考資料・レビュー履歴と指摘・GitHub 紐づけと状態）。文は純粋な `aiText.ts`・`aiReviewText.ts`・`aiGitHubText.ts`
- `turnParts.ts`: 指示に添える文脈（order 65）。`turnNotes.ts`: 人の番へ移したことを通知へ（`addTurnNote`）
- `githubStates.ts`: GitHub 紐づけの状態（github の `lookupItems` に聞く。組み立てが両方を作ったときだけ `provideGitHub` でつなぐ）。詳細画面は `GET …/github-states`
- `stepLists.ts`・`stepListModel.ts`・`stepEdits.ts`・`db/steps.ts`: ステップのリストと完了条件

## 決まり
- どれも聞かずに使わせ、記録は `ai`。作る・改名・取消理由・候補のゴミ箱・フォルダ操作は頼まれたときだけ。
- 状態は `edit_task` の `state` でどこへでも聞かずに移す（完了・取消も。終えたら `nextStateOf` の先へ）。実装中への移行時は同一プロジェクトのチャット（`self.project_id === project.id`）からのみ作業場所を記録する。実装後レビュー中への移行時は呼んだチャットの作業場所を記録する。
- レビュー指摘は `edit_task` の `add_finding`・`update_finding` で扱う（AI は修正内容を添えた `fixed` と再レビュー時の `open` のみ。`wont_fix` は人だけ）。
- GitHub の紐づけは `edit_task` の `add_github`（URL か「#番号」。番号は連携先で `resolveNumber` が引く）・`remove_github`。作った PR・Issue は聞かずに紐づけ、ほかは頼まれたときだけ。承認の前に `prepare` で確かめる。
- 実装待ちにする・つなぎ替え・候補の完了/取消は `propose_task` で確かめを出し（`proposalApplies`）、結果に `proposalMark` を書く。
- `listOnEnter`: ステップ作成ではその種類の最新にチェックがなければ使い、あれば次を作る。実装中・修正中では続きを確定し、印がなければ最下行へ（修正中へ直に入ると、終えたレビュー後の直し）。選んだリストがいまのリスト（`used_at`）。
- 足す行は印の上へ（`add_step` の `goal` は最下行に印を付け、`set_goal` は印だけ移す）。AI は ☑ の行を直す・消す・外すを断る（`aiStepBlock`。人はいつでも）。観点は確かめなし（`write_review_steps`）。
- つなぐのは呼んだチャットだけで、未接続のときのみ（接続済みは `relink_chat` 確かめ）。共通チャットは `project`・`ref_project` で他プロジェクトも指し、`approveAiWrite` で承認を聞く。
- AI に見せないノート（`hiddenDirs`）は文脈に出さず、参照追加も断る。一覧は既定で完了・取消を省く。
- 文脈は `standingContext`（無くなったら `TASK_CONTEXT_GONE`）、押した結果は一度だけ `turnContext`（伝えた ID は `afterTurn` で覚え、`onForget` で捨てる）。
- GitHub の状態はメモリだけに覚える（アカウント・ホスト・リポジトリ・番号ごと）。待つのは送るたび 2 秒・`read_task` と詳細画面 10 秒で、間に合わなければ最後に確認したもの。聞いている途中の紐づけは聞き直さず、つながらなかったアカウント・ホストだけ 5 分待たない（裏で聞き直すのは 1 分に 1 回）。失敗は投げない。文脈の行は理由と時刻を入れず（同じ文なら添え直さない）、理由は `read_task` だけ。

## 落とし穴
- ツールを変えたら `app/core/net/mcpTools.test.ts` を `--update` で直す。
- テスト: `tools`・`tools.proposals`・`tools.github`・`aiGitHubText`・`routes.reviews`・`routes.reviewQueue`・`routes.branchSuggest`・`routes.githubLinks`・`githubStates`・`turnParts`・`turnNotes`・`aiText`・`paletteItems`・`routes.stepLists`・`stepListModel`・`backupSteps`。
