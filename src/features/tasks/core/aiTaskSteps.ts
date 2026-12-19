// タスクの AI のツールのうち、ステップを変えるもの（edit_task の add_step・set_goal・edit_step・remove_step と、check_step のステップのチェック）。
// AI はチェックの付いたステップを直す・消す・外すを断る（stepListModel.ts の aiStepBlock。人はいつでも）。作業しているリストに全部チェックが入ったら、次へ移すよう案内する
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { nextStateOf, stepProgress } from "@shared/tasks/flow";
import { countSteps, currentStepList, stepListName, stepsOfList } from "@shared/tasks/steps";
import type { TaskStep } from "@shared/tasks/types";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";
import { aiStepBlock } from "./stepListModel";

/** ステップを変える edit_task の引数 */
export interface StepToolInput {
  kind: "add_step" | "set_goal" | "edit_step" | "remove_step";
  text?: string;
  step_id?: number;
  after?: number | null;
  goal?: boolean;
}

/** タスクのステップ（どのリストのものでも。label は taskRef。共通のチャットからほかのプロジェクトを指せば、番号の前にプロジェクトの名前） */
export function stepOf(d: TaskToolDeps, row: TaskRow, label: string, stepId: number): TaskStep {
  const step = d.service.steps.get(row.id, stepId);
  if (!step) throw new Error(`${label}にステップ ID ${stepId} はありません（read_task で ID を確かめてください）`);
  return step;
}

/** ステップの入っているリストの呼び名（かぎかっこ付きの「実装 2」「直し 1」） */
function placeOf(d: TaskToolDeps, row: TaskRow, step: TaskStep): string {
  const list = d.service.steps.lists.get(row.id, step.list_id);
  return list ? `「${stepListName(list)}」` : "リスト";
}

/** ステップを足す・完了条件にする・直す・消す（approve は承認を聞く。聞く前に断れるものは先に断る） */
export async function runStepTool(d: TaskToolDeps, project: Project, row: TaskRow, label: string, input: StepToolInput, approve: (what: string) => Promise<void>): Promise<string> {
  if (input.kind === "add_step") {
    const text = need(input.text, "text", input.kind);
    if (input.after != null) stepOf(d, row, label, input.after);
    if (input.goal && input.after !== undefined) throw new Error("goal: true の行は after を付けずに足してください（いちばん下に入り、前の完了条件の印は外れます）");
    await approve(`ステップ「${text}」を足す${input.goal ? "（完了条件にする）" : ""}`);
    const step = await d.edits.steps.add(project, row.number, { text, after: input.after, goal: input.goal }, "ai");
    return `${label}の${placeOf(d, row, step)}にステップ「${step.text}」（ID ${step.id}）を足しました${step.is_goal ? "（完了条件。前の完了条件の印は外れました）" : ""}。`;
  }
  const step = stepOf(d, row, label, need(input.step_id, "step_id", input.kind));
  if (input.kind === "set_goal") {
    if (step.is_goal) return `ステップ ID ${step.id} は、もう${placeOf(d, row, step)}の完了条件です。`;
    await approve(`ステップ ID ${step.id}「${step.text}」を完了条件にする`);
    await d.edits.steps.setGoal(project, row.number, step.id, "ai");
    return `${label}の${placeOf(d, row, step)}の完了条件を、ステップ ID ${step.id}「${step.text}」にしました（前の完了条件の印は外れました）。`;
  }
  const blocked = aiStepBlock(step);
  if (blocked !== null) throw new Error(blocked);
  if (input.kind === "edit_step") {
    const text = need(input.text, "text", input.kind);
    await approve(`ステップ ID ${step.id} を「${text}」に直す`);
    await d.edits.steps.setText(project, row.number, step.id, text, "ai");
    return `${label}のステップ ID ${step.id} を「${text.trim()}」に直しました。`;
  }
  await approve(`ステップ ID ${step.id}「${step.text}」を消す`);
  await d.edits.steps.remove(project, row.number, step.id, "ai");
  return `${label}のステップ ID ${step.id}「${step.text}」を消しました。`;
}

/** ステップのチェックを入れる・外す（check_step。チェックの付いたものは外さない。作業しているリストに全部入ったら、次へ移すよう案内する） */
export async function checkStepTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  stepId: number,
  checked: boolean,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const step = stepOf(d, row, label, stepId);
  if ((step.checked_at !== null) === checked) return `ステップ ID ${step.id} は、もうチェックが${checked ? "入っています" : "外れています"}。`;
  const blocked = checked ? null : aiStepBlock(step);
  if (blocked !== null) throw new Error(blocked);
  await approve(`ステップ ID ${step.id} のチェックを${checked ? "入れる" : "外す"}`);
  await d.edits.steps.check(project, row.number, step.id, checked, "ai");
  const { checked: done, total } = countSteps(stepsOfList(d.service.steps.list(row.id), step.list_id));
  const state = d.service.require(project, row.number).state;
  // 作業しているリスト（実装中・修正中のいまのリスト）を全部チェックしたら、次へ移すよう案内する
  const current = currentStepList(d.service.steps.lists.list(row.id));
  const working = step.list_id === current?.id && (state === "implementing" || state === "impl_review_fixing");
  const next = nextStateOf(state);
  const hint = `全部のステップにチェックが入りました。作業を終えたら、edit_task の state で${next ? `${TASK_STATE_LABELS[next]}（${next}）` : "次の状態"}にしてください（聞かずに移せます）。`;
  return [`${label}の${placeOf(d, row, step)}のステップ ID ${step.id}「${step.text}」のチェックを${checked ? "入れました" : "外しました"}（${stepProgress(done, total)}）。`, ...(done === total && working ? [hint] : [])].join("");
}
