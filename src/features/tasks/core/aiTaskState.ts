// タスクの AI ツールによる状態変更（edit_task の kind: state）。同一プロジェクトのチャットからの実行開始・レビュー開始だけ作業場所を記録する
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { aiCanMove } from "@shared/tasks/flow";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

/** 聞かずに移せないときの理由と、代わりにすること（label は taskRef） */
function moveRefused(row: TaskRow, to: TaskState, label: string): string {
  const from = TASK_STATE_LABELS[row.state];
  if (row.state === "considering" && (to === "ready" || to === "running"))
    return `${label}は検討中です。先にステップを下書きして、実行待ちにする確かめ（propose_task の confirm_steps）を出してください（実行待ちにするのは利用者）。`;
  if (to === "done") return `${label}を完了にするのは利用者だけです（${from}のまま利用者に伝えてください）。`;
  if (to === "review_fixing") return `${label}をレビュー指摘修正中にするのは利用者だけです（利用者が直す指摘を選んで始めます）。`;
  if (to === "cancelled") return `取消にするなら、propose_task の cancel で確かめを出してください（取消にするのは利用者）。`;
  if (row.state === "cancelled") return `${label}は取消です。続けるなら、戻す確かめ（propose_task の restore）を出してください（戻すのは利用者）。`;
  return `${label}は${from}なので、${TASK_STATE_LABELS[to]}には移せません。`;
}

/** 移したあとに次にすること（なければ空） */
const AFTER_MOVE: Partial<Record<TaskState, string>> = {
  review_waiting: "レビューを頼むか、そのまま完了にするかは利用者が決めます（指摘修正後は再レビューが必要です）。",
  reviewing:
    "始めにいまの回のレビューのリストに見る観点を書き（edit_task の write_review_steps）、見たら check_step でチェックを入れます。見つけた問題は edit_task の add_finding で登録し（再指摘は update_finding で未対応に戻す）、終えたら確認待ちにしてください。",
  confirming: "利用者がレビュー指摘を読んで、指摘を選んで修正するか、見送るか、完了にするかを決めます。",
  considering:
    "ステップの新しい回を始めました（実行のリストは空。前の回は残ります）。新しい回の実行のステップを下書きして（edit_task の add_step）、実行待ちにする確かめ（propose_task の confirm_steps）を出してください。",
};

/** edit_task の state 更新を処理する（共通チャットなど別プロジェクトからの更新では作業場所を記録しない） */
export async function runTaskStateTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  self: Chat,
  chatId: number,
  rawState: TaskState | undefined,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const to = need(rawState, "state", "state");
  if (row.state === to) return `${label}は、もう${TASK_STATE_LABELS[to]}です。`;
  if (!aiCanMove(row.state, to)) throw new Error(moveRefused(row, to, label));
  await approve(`状態を${TASK_STATE_LABELS[to]}にする`);
  const sameProject = self.project_id === project.id;
  const workplace = sameProject && to === "reviewing" ? workplaceOfChat(self) : undefined;
  const implWorkplace = sameProject && to === "running" ? workplaceOfChat(self) : undefined;
  await d.edits.setState(project, row.number, to, "ai", { workplace, implWorkplace });
  d.turnNotes.moved(chatId, project.id, row.number, to);
  return `${label}を${TASK_STATE_LABELS[to]}にしました。${AFTER_MOVE[to] ?? ""}`;
}
