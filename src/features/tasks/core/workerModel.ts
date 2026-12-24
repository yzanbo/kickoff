// 作業を頼まれたチャット（tasks の worker_chat_id。ロックが見るチャット）を決める純粋な決まり: 状態を移したとき・AI が作業の書き込みをしたとき・
// 頼むボタンで頼んだときに、決める・替えない・入れ替える・空にするを選ぶ。いまの依頼の番号（request_number）も、それと一緒に決める。
// どの AI の書き込みが作業の書き込み（いまの青の状態の作業に当たるもの）かも、ここで決める
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { FindingStatus } from "@shared/tasks/reviews";
import type { TaskEditKind } from "@shared/tasks/tools";
import type { TaskMoveVia } from "@shared/tasks/types";

/** 作業を頼まれたチャットをどうするか（set = そのチャットにする・keep = 替えない・clear = 空にする） */
export type WorkerChange = { kind: "set"; chatId: number } | { kind: "keep" } | { kind: "clear" };

/** 移した人（人は移し方の印と、頼むボタンで頼んだチャット（ほかの道は null）。AI はそのチャットと、それが作業を頼まれたチャットかその子孫か） */
export type WorkerMover = { actor: "user"; via: TaskMoveVia | undefined; chatId: number | null } | { actor: "ai"; chatId: number; underWorker: boolean };

const KEEP: WorkerChange = { kind: "keep" };
const CLEAR: WorkerChange = { kind: "clear" };

/**
 * 状態を移したとき（頼むボタンで移さずに頼んだときは from と to が同じ）の作業を頼まれたチャット。from は移す前の状態で、レビューを中断してから移すときも
 * 中断する前の状態（状態の履歴は 2 行でも 1 回の移しとして見る。レビューのターンを続けている頼まれたチャットを、ロックから外さないため）。
 * 青でない状態へ移ったら、だれが移しても空にする（次の作業で、前の作業のチャットの子が「替えない」に当たらないように）。人が元に戻すボタンで青へ戻したときも空にする。
 * 頼むボタンは頼んだチャットにし、人のほかの道（知らせのボタン）は替えない。AI は、青のあいだの移しで作業を頼まれたチャットかその子孫なら替えず、ほかはその AI のチャットにする
 * （その外の AI のロック中の移しは、その前に断ってある）
 */
export function workerOnMove(from: TaskState, to: TaskState, by: WorkerMover): WorkerChange {
  if (!isAiTurnState(to)) return CLEAR;
  if (by.actor === "user") {
    if (by.via === "undo") return CLEAR;
    return by.chatId === null ? KEEP : { kind: "set", chatId: by.chatId };
  }
  return isAiTurnState(from) && by.underWorker ? KEEP : { kind: "set", chatId: by.chatId };
}

/**
 * AI が作業の書き込みをしたときの作業を頼まれたチャット（青の状態だけで呼ぶ）。まだなければ、その AI のチャットにする。作業を頼まれたチャットかその子孫の AI なら替えない。
 * その外の AI は、ロックが外れていれば入れ替える（止まったあとに、ほかのチャットで続きを頼んだときのため。ロック中は書き込む前に断るが、
 * 書き込んでいるあいだにロックがかかったときも入れ替えない）
 */
export function workerOnWorkWrite(worker: number | null, chatId: number, underWorker: boolean, locked: boolean): WorkerChange {
  if (worker === null) return { kind: "set", chatId };
  return underWorker || locked ? KEEP : { kind: "set", chatId };
}

/** 作業を頼まれたチャットを決めたきっかけ（button = 頼むボタンで頼んだ・その依頼の番号 / user = 人のほかの移し / ai = AI の移しと作業の書き込み） */
export type RequestCause = { kind: "button"; request: number } | { kind: "user" } | { kind: "ai" };

/**
 * 作業を頼まれたチャットを決めたあとの、いまの依頼の番号（ない = null）。頼むボタンはその依頼の番号にし、人のほかの移しは消す（頼んだときの状態でなくなるため）。
 * AI は、作業を頼まれたチャットが替わった（入れ替わった・空になった）ら消し、替わらなければ残す（状態を移しても、送る直前に状態で照らし合わせる）
 */
export function requestAfter(current: number | null, worker: number | null, nextWorker: number | null, cause: RequestCause): number | null {
  if (cause.kind === "button") return cause.request;
  if (cause.kind === "user") return null;
  return nextWorker === worker ? current : null;
}

/** AI の書き込みの種類（edit_task の kind と、check_step のステップ・観点。指摘の更新は、修正済みにする・未対応に戻す（再指摘）を分ける） */
export type AiTaskWrite = TaskEditKind | "check_step" | "check_viewpoint" | "fix_finding" | "reopen_finding";

/** edit_task の書き込みの種類（update_finding は行き先の状態で分ける） */
export const editWriteOf = (kind: TaskEditKind, status: FindingStatus | undefined): AiTaskWrite =>
  kind !== "update_finding" ? kind : status === "fixed" ? "fix_finding" : status === "open" ? "reopen_finding" : kind;

/** 作業の組（steps = ステップ作成のステップ・完了条件の印・fix = 実装中と修正中のステップのチェック・修正済み・review = レビュー中の観点・指摘・再指摘・新しい回） */
type WorkKind = "steps" | "fix" | "review";

/**
 * 書き込みの種類ごとの作業の組（null = どの状態でも作業の書き込みにしない。相談の中の書き込みとして何もしない）。種類を足したら、ここに書かないと
 * 型の誤りになる（書き忘れて作業でないとみなされると、ロック中でもほかのチャットの AI から通るため）。レビューの観点を書くことと新しい回にするのも
 * 作業に入れる（外の AI がロック中に、作業中の回を閉じないように）
 */
const WRITE_WORKS: Record<AiTaskWrite, WorkKind | null> = {
  add_step: "steps",
  edit_step: "steps",
  remove_step: "steps",
  set_goal: "steps",
  check_step: "fix",
  fix_finding: "fix",
  write_viewpoints: "review",
  add_viewpoint: "review",
  edit_viewpoint: "review",
  remove_viewpoint: "review",
  check_viewpoint: "review",
  add_finding: "review",
  reopen_finding: "review",
  new_review: "review",
  update_finding: null,
  answer_finding: null,
  select_findings: null,
  add_ref: null,
  remove_ref: null,
  add_github: null,
  remove_github: null,
  add_waits: null,
  remove_waits: null,
  rename: null,
  cancel_reason: null,
  state: null,
};

/**
 * 状態ごとの作業の組（AI の番（青）の状態だけ。ほかは null）。"move" は、ファイルを書くだけでタスクの作業の書き込みがない状態で、代わりに
 * AI がもうその状態のタスクに同じ状態を指定したときに、作業を頼まれたチャットを決める（claimsByMove）。状態を足したら、ここに書かないと型の誤りになる
 */
const STATE_WORKS: Record<TaskState, WorkKind | "move" | null> = {
  spec_writing: null,
  spec_reviewing: "review",
  spec_review_checking: null,
  spec_review_fixing: "fix",
  spec_review_fixed: null,
  design_writing: "move",
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: "steps",
  implementing: "fix",
  impl_review_waiting: null,
  impl_reviewing: "review",
  impl_review_checking: null,
  impl_review_fix_step_writing: "steps",
  impl_review_fixing: "fix",
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/** いまの状態の作業に当たる AI の書き込みか（作業を頼まれたチャットを決める・入れ替える・ロック中に断るもの。ほかの書き込みは、相談の中の書き込みとして何もしない） */
export const isWorkWrite = (state: TaskState, write: AiTaskWrite): boolean => STATE_WORKS[state] !== null && STATE_WORKS[state] === WRITE_WORKS[write];

/** 作業の書き込みがなく、AI が同じ状態を指定し直したときに、作業を頼まれたチャットを決める状態か（止まったあとの続きを、文でほかのチャットに頼んだときのため） */
export const claimsByMove = (state: TaskState): boolean => STATE_WORKS[state] === "move";
