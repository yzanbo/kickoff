// レビューの回を始める・続ける・閉じる決め方と、AI がレビュー中から移すときの抜け方（純粋な関数。どれも側ごと）
import type { TaskState } from "@shared/chat/chatTask";
import {
  reviewCheckingStateOf,
  reviewFallbackBackOf,
  reviewingSideOf,
  type ReviewPart,
  type ReviewSide,
  type ReviewStatus,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";

/** 回を始めるときにすること（continue = 進行中を続ける・resume = 中断中を続ける・restart = 中断中を閉じて新しい回・new = 新しい回） */
export type BeginPlan = { kind: "continue"; id: number } | { kind: "resume"; id: number } | { kind: "restart"; closeId: number } | { kind: "new" };

/**
 * 回を始めるときにすること（その側のまだ終えていない記録 open と、いま見ているものの記録 snapshot から決める）。進行中なら比べずに続ける
 * （止まったレビューを［続ける］で続けるのは中断ではないため）。中断中なら見ていたものを比べ、同じなら続き、違えば（どちらかが比べられなければ違うとみなす）
 * その回を閉じて新しい回にする（☑ の観点は AI が外せないので、直したところを観点の最初から見直すため）。なければ新しい回
 */
export function beginPlanOf(open: { id: number; status: ReviewStatus; snapshot: string | null } | undefined, snapshot: string | null): BeginPlan {
  if (!open) return { kind: "new" };
  if (open.status === "in_progress") return { kind: "continue", id: open.id };
  return open.snapshot !== null && snapshot !== null && open.snapshot === snapshot ? { kind: "resume", id: open.id } : { kind: "restart", closeId: open.id };
}

/** 中断して戻る先（状態の履歴の最後の行が、いまのレビュー中へ入った行なら、その from。分からなければ流れの 1 つ前。レビュー中でなければ null） */
export function reviewBackOf(last: { from: TaskState; to: TaskState } | undefined, state: TaskState): TaskState | null {
  const side = reviewingSideOf(state);
  if (side === null) return null;
  return last && last.to === state && last.from !== state ? last.from : reviewFallbackBackOf(side);
}

/** AI がレビュー中から移すときの抜け方（finish = 終えて確認へ・not_started = 回が始まる前なので確認へは移せない・interrupt = 中断して戻し、then があればそこへ移す） */
export type ReviewLeave = { kind: "finish" } | { kind: "not_started" } | { kind: "interrupt"; back: TaskState; then: TaskState | null };

/** 回が始まる前に AI が確認へ移そうとしたときの断り（観点を書けば回が始まるので、それを促す） */
export const AI_REVIEW_NOT_STARTED = "まだレビューを始めていません。観点を書いてレビューするか、中断して戻してください";

/**
 * レビュー中から移すときの抜け方。AI のツールは移す先しか受け取らないので、移す先で決める: その側の確認へは終えてから
 * （回が始まる前は終える回がないので断る。ただし入る前の状態が確認なら、中断して戻すのと同じ）、ほか（完了・取消も）は中断して入る前の状態 back へ
 * 戻してから移す（状態の履歴に 2 行。［完了にしない］の戻す先が、レビュー中ではなく中断で戻った先になるように）。
 * 人の「中断して戻す」（undo）は、戻る先が確認でも終えない（確認から入り直したレビューで、終えるか中断かを人が選べるように）。レビュー中でなければ null
 */
export function reviewLeaveOf(from: TaskState, to: TaskState, started: boolean, back: TaskState, undo = false): ReviewLeave | null {
  const side = reviewingSideOf(from);
  if (side === null || to === from) return null;
  const interrupt: ReviewLeave = { kind: "interrupt", back, then: to === back ? null : to };
  if (to !== reviewCheckingStateOf(side) || (undo && to === back)) return interrupt;
  if (started) return { kind: "finish" };
  return to === back ? interrupt : { kind: "not_started" };
}

/** AI が変えられない観点の理由（☑ は直せない・消せない・チェックを外せない。どこまで見たかの記録を残すため。人はいつでも。aiStepBlock と同じ形） */
export const aiViewpointBlock = (v: Pick<TaskReviewViewpoint, "id" | "checked_at">): string | null =>
  v.checked_at !== null ? `観点 ID ${v.id} はチェック済みなので、AI は変えられません。誤りに気づいたら、チャットで利用者に伝えてください` : null;

/** 側に合う部分（仕様レビューは部分を持たないので null。実装後レビューは省けばコード） */
export const partForSide = (side: ReviewSide, part: ReviewPart | null | undefined): ReviewPart | null => (side === "spec" ? null : (part ?? "code"));
