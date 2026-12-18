// タスクの AI ツールによる状態変更（edit_task の kind: state）。どの状態へも聞かずに移せる（flow.ts）。
// 同一プロジェクトのチャットからの実装開始・実装後レビュー開始だけ作業場所を記録する
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

/** 移したあとに次にすること（なければ空） */
const AFTER_MOVE: Partial<Record<TaskState, string>> = {
  impl_review_waiting: "実装後レビューを頼むか、そのまま完了にするかは利用者が決めます。",
  impl_reviewing:
    "始めにいまの回のレビューの観点を書き（edit_task の write_review_steps）、見たら check_step でチェックを入れます。見つけた問題は edit_task の add_finding で登録し（再指摘は update_finding で未対応に戻す）、終えたら実装後レビュー確認（impl_review_checking）にしてください。",
  impl_review_checking: "利用者がレビュー指摘を読んで、指摘を選んで修正するか、見送るか、完了にするかを決めます。",
  impl_review_fixed: "再レビュー（実装後レビューを頼む）か完了かは利用者が決めます。",
  impl_step_writing: "いまのリストにステップを書いてください（完了条件の行は add_step の goal: true）。",
  impl_review_fix_step_writing: "いまのリスト（直し N）に、修正対象の指摘を直すステップを書いてください（完了条件の行は add_step の goal: true）。",
  spec_writing: "ステップ・チェック・修正対象の印はそのままです。ステップを直したら、実装待ちにする確かめ（propose_task の confirm_steps）を出してください。",
};

/** edit_task の state 更新を処理する（共通チャットなど別プロジェクトからの更新では作業場所を記録しない。reason は取消にするときの理由で、省ける） */
export async function runTaskStateTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  self: Chat,
  chatId: number,
  rawState: TaskState | undefined,
  reason: string | undefined,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const to = need(rawState, "state", "state");
  if (row.state === to) return `${label}は、もう${TASK_STATE_LABELS[to]}です。`;
  await approve(`状態を${TASK_STATE_LABELS[to]}にする`);
  const sameProject = self.project_id === project.id;
  const workplace = sameProject && to === "impl_reviewing" ? workplaceOfChat(self) : undefined;
  const implWorkplace = sameProject && to === "implementing" ? workplaceOfChat(self) : undefined;
  await d.edits.setState(project, row.number, to, "ai", { workplace, implWorkplace, ...(to === "cancelled" ? { reason } : {}) });
  d.turnNotes.moved(chatId, project.id, row.number, to);
  return `${label}を${TASK_STATE_LABELS[to]}にしました。${AFTER_MOVE[to] ?? ""}`;
}
