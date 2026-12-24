// 完了待ちの操作（保存・外す・「✓」を消す・始める前と完了の前の確かめ・終わった知らせ）。
// openTargets.ts は読まない（openTargets → 画面 → ここ、の輪になる）ので、開くのは open と openToolView に頼む
import type { TaskState } from "@shared/chat/chatTask";
import { openWaitsOf } from "@shared/chat/chatWaits";
import type { EndedWait } from "@shared/tasks/closing";
import type { TaskSummary } from "@shared/tasks/types";
import { TASKS_VIEW_NAME } from "@shared/tasks/viewNames";
import { doneWaitsQuestion, endedWaitsText, startsImpl, startWaitsQuestion, type TaskWaitsBody } from "@shared/tasks/waits";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { open } from "@/foundation/ui/navigation/open";
import { openToolView } from "@/features/projects/ui";
import { taskWaitsApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/** 差分を保存する（断られたら投げる。ダイアログが理由を出して開いたままにするため） */
export async function saveTaskWaits(projectId: number, number: number, body: TaskWaitsBody): Promise<void> {
  putTaskDetail(projectId, await taskWaitsApi("POST /api/projects/:projectId/tasks/:number/waits", { params: { projectId, number }, body }));
}

/** 待ちを外す（ids = 待ちの ID。もうないものは、コアが飛ばす） */
export const removeTaskWaits = (projectId: number, number: number, ids: readonly number[]): Promise<void> =>
  saveTaskWaits(projectId, number, { add: [], remove: [...ids], reasons: [] }).catch((e: unknown) => void reportFailure("完了待ちを外せませんでした")(e));

/** 「✓ 待ちが終わりました」を消す（自分で開いたとき。出ていなければコアは何もしない。消せなくても、次に開けば消えるので知らせない） */
export const markWaitsEndedSeen = (projectId: number, number: number): void =>
  void taskWaitsApi("DELETE /api/projects/:projectId/tasks/:number/waits-ended", { params: { projectId, number } }).catch(() => undefined);

/** ［実行する］で始める前の確かめ（from = 枠が描いている状態・to = 押すと移す先。実装を新しく始めるのでなければ聞かない）。始めてよければ true */
export async function confirmStartWaits(task: TaskSummary, from: TaskState, to: TaskState | null): Promise<boolean> {
  const title = to !== null && startsImpl(from, to) ? startWaitsQuestion(openWaitsOf(task)) : null;
  return title === null || (await confirm({ title, confirmLabel: "始める" })) !== null;
}

/** ［完了にする］の前の確かめ。完了にしてよければ true */
export async function confirmDoneWaits(task: TaskSummary): Promise<boolean> {
  const title = doneWaitsQuestion(openWaitsOf(task));
  return title === null || (await confirm({ title, confirmLabel: "完了にする" })) !== null;
}

/** 完了にして待ちが終わったタスクの知らせ（1 件ならそのタスク、いくつもあれば一覧を開く） */
export function showEndedWaits(projectId: number, ended: readonly EndedWait[]): void {
  const [first] = ended;
  if (!first) return;
  const run = () => (ended.length === 1 ? void open({ kind: "task", projectId, number: first.number }) : void openToolView(projectId, TASKS_VIEW_NAME.id, { kind: "taskList" }));
  showToast(endedWaitsText(ended), { label: "開く", run });
}
