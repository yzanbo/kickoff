// ステップのリストの決まり（純粋な関数）: 状態に入ったときにどのリストを作る・使うか、足す行の位置、AI がステップを変えられるか
import type { TaskState } from "@shared/chat/chatTask";
import type { StepListKind, TaskStepList } from "@shared/tasks/steps";
import type { TaskStep } from "@shared/tasks/types";
import type { StepPlace } from "./db/steps";

/** リストを選ぶのに要る、リストの様子（checked = チェックの付いた行がある） */
export type ListFacts = Pick<TaskStepList, "id" | "kind" | "created_at"> & { checked: boolean };

/** 状態に入ったときのリストの扱い（reuse = そのリストを使う・create = 新しく作る。confirm = 確定し、印の行がなければいちばん下に付ける） */
export interface ListOnEnter {
  list: { reuse: number } | { create: StepListKind };
  confirm: boolean;
}

/** リストを作る・使う状態と、そのリストの種類（仕様の側の状態にはリストを作らない） */
const LIST_KIND_OF: Partial<Record<TaskState, StepListKind>> = {
  impl_step_writing: "impl",
  implementing: "impl",
  impl_review_fix_step_writing: "fix",
  impl_review_fixing: "fix",
};

const newest = (lists: readonly ListFacts[]): ListFacts | undefined => lists.reduce<ListFacts | undefined>((a, l) => (a === undefined || l.id > a.id ? l : a), undefined);

/**
 * 状態 to に入ったときのリストの扱い（リストを持たない状態は null。reviewCompletedAt = 終えた実装後レビューのうち、いちばん新しいものの完了の時刻）。
 * - ステップ作成（実装・修正）: その種類のいちばん新しいリストにチェックがなく、それがいまのリスト（いちばん新しく作ったもの）なら使い回し、ほかは新しく作る。
 *   チェックがあれば、そのリストで作業を進めたので次の番号にする。いまのリストでないものを使い回すと、位置を指定せずに足す行が別の種類のリストに入るため
 * - 実装中: いちばん新しい実装のリストの続き（なければ作る）。直接入るのは、たいてい続きをしたいときなので、空のリストを増やさない
 * - 修正中: 修正ステップ作成から来たら、いちばん新しい直しのリスト。ほかから来たら、その完了のあとに作った直しのリストの続き（なければ作る。
 *   前のレビューのための済んだリストに、新しい直しを混ぜないため）
 */
export function listOnEnter(to: TaskState, from: TaskState, lists: readonly ListFacts[], reviewCompletedAt: string | null): ListOnEnter | null {
  const kind = LIST_KIND_OF[to];
  if (kind === undefined) return null;
  const latest = newest(lists.filter((l) => l.kind === kind));
  if (to === "impl_step_writing" || to === "impl_review_fix_step_writing") {
    const reusable = latest !== undefined && !latest.checked && latest.id === newest(lists)?.id;
    return { list: reusable ? { reuse: latest.id } : { create: kind }, confirm: false };
  }
  const direct = to === "impl_review_fixing" && from !== "impl_review_fix_step_writing";
  const beforeReview = latest !== undefined && reviewCompletedAt !== null && latest.created_at < reviewCompletedAt;
  return { list: latest !== undefined && !(direct && beforeReview) ? { reuse: latest.id } : { create: kind }, confirm: true };
}

/**
 * 足す行の位置。goal（印を付けて足す）はいちばん下（前の印は外れる）。after を渡したらその行の後ろ（null は先頭）。
 * どちらでもなければ印の行の上（goalId = そのリストの印の行。印の行がなければいちばん下）: 完了条件の行を最後に保ったまま、作業の行を足せるように
 */
export function addPlaceOf(after: number | null | undefined, goal: boolean, goalId: number | null): StepPlace {
  if (goal) return "end";
  if (after === null) return "top";
  if (after !== undefined) return { after };
  return goalId !== null ? { before: goalId } : "end";
}

/**
 * AI がそのステップの文・チェックを変えられないときの理由（チェックの付いた行は変えない。終えた作業の記録を守るため。人はいつでも変えられる。
 * 印の付け替えは文もチェックも変えないので止めない）。変えられれば null
 */
export const aiStepBlock = (step: Pick<TaskStep, "id" | "checked_at">): string | null =>
  step.checked_at !== null ? `ステップ ID ${step.id} はチェック済みなので、AI は変えられません。誤りに気づいたら、チャットで利用者に伝えてください` : null;
