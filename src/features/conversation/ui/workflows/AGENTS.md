# ワークフローの表示（`features/conversation/ui/workflows`）

Claude Code のワークフロー（多くのサブエージェントを動かす 1 回）の進み・終わりの行・［再開］。記録の書き方は `src/features/chat/core/run/turn/AGENTS.md`、数え方と再開できるかは `@shared/chat/workflows.ts`（コアと共通）。

- 様子は記録 `workflow` の 1 行を書き換えて届く。流れには出さず、`workflowRuns`（記録全体から）で読む。流れに出すのは終わりの記録 `workflow_end` の行（`WorkflowEndNote`）だけ。
- 動いている間は、裏の作業の一覧の行（`WorkflowTaskRow`）。中のサブエージェントの一覧 `WorkflowAgents` は、終わりの行の内訳と同じ部品。
- 中のサブエージェントは、サブエージェントの一覧（`features/subagents`）には入らない。承認のカードの「〜からの依頼」は `agent_id` で `workflowRuns` から探す。
- ［再開］（`WorkflowResumeButton`）は、終わりの行と、途中で止まったお知らせ（`notice` の `stopped_workflows`）に出す。出し方は `resumeStateOf` だけで決める。頼むと、指示に `resume_workflows`（task_id）の印を付けて「いま」で送り、再開に要る値はコアが添える。
- 続きからの再試行と子チャットのカードの再開は、どれが止まったかを画面で選ばず、`resume_workflows: "stopped"` をコアに渡す。
