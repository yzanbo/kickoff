// タスクの状態変更とレビューの回・直す指摘の ☑ の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）。
// 状態を移す共通の部品（moveInTx・ロックで断る・実装の作業場所の記録）は stateMoves.ts、頼むボタンの移しは startMoves.ts、人の実装の作業場所の記録は implWorkplaceEdits.ts。
// レビュー中から抜けるのは「終えて確認にする」と「中断して戻す」だけ（人は flow.ts の reviewExitBlockReason、AI は reviewRoundModel.ts の reviewLeaveOf）。
// 作業を頼まれたチャットといまの依頼の番号は、移すのと同じトランザクションで決め（workerModel.ts・workerEdits.ts）、ロック中（locks.ts）は人とほかのチャットの AI の移し・頼むボタンを断る。
// 青の状態から人か外の AI が移した・作業を頼まれたチャットが入れ替わったら、確定したあとで前のチャットとその子孫の止まった作業を取り消す（stoppedWork.ts）
import type { Project } from "@shared/projects/types";
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { ClosingResult, EndedWait } from "@shared/tasks/closing";
import { doneEntryBlockReason, moveBlockReason, reviewExitBlockReason, undoBlockReason, type DoneEntry } from "@shared/tasks/flow";
import { lockMoveNotice } from "@shared/tasks/lock";
import { reviewFallbackBackOf, reviewingSideOf } from "@shared/tasks/reviews";
import type { Actor, TaskMoveVia } from "@shared/tasks/types";
import type { TaskWorkplace } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { EditNames } from "./edits";
import { closingBackOf } from "./closing/closingModel";
import { createImplWorkplaceEdits } from "./implWorkplaceEdits";
import { AI_REVIEW_NOT_STARTED, reviewBackOf, reviewLeaveOf, type ReviewLeave } from "./reviewRoundModel";
import type { TaskService } from "./service";
import { createStartMoves } from "./startMoves";
import { createStateMoves } from "./stateMoves";
import type { TaskStoppedWork } from "./stoppedWork";
import { cancelPlanOf, type StoppedWorkPlan } from "./stoppedWorkModel";
import { endWaits } from "./waitEdits";
import { createWorkerEdits } from "./workerEdits";
import { workerOnMove, type RequestCause, type WorkerMover } from "./workerModel";

/** 状態変更の追加引数（人が移す道・取消理由（省ける）・実装の作業場所） */
export interface SetStateOptions {
  /** 人が移す道（PATCH の via。頼むルートは start。AI のツールは省く） */
  via?: TaskMoveVia;
  reason?: string | null;
  implWorkplace?: TaskWorkplace | null;
  /** AI が移したときのそのチャットと、頼むボタンで頼んだチャット（作業を頼まれたチャットを決める。人のほかの道は省く） */
  chatId?: number;
  /** 片付けの手順からの移し（片付けている途中でも通し、完了確認から完了へ入れる。外からは渡せない） */
  closing?: true;
  /** 新しいチャットで頼むボタンで頼んだ依頼の番号（いまの番号にする。省けば、人の移しは消し、AI の移しは作業を頼まれたチャットが替わったら消す） */
  request?: number;
}

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

/** 移したきっかけ（いまの依頼の番号の決まりに渡す形） */
const causeOf = (actor: Actor, opts: SetStateOptions): RequestCause =>
  opts.request !== undefined ? { kind: "button", request: opts.request } : actor === "user" ? { kind: "user" } : { kind: "ai" };

export function createStateEdits(s: TaskService, clock: Pick<Clock, "iso">, stopped: TaskStoppedWork, chats: Pick<EditNames, "freeFor" | "linkedTo">) {
  const moves = createStateMoves(s);
  const { refuseLocked, moveInTx } = moves;
  const workers = createWorkerEdits(s, clock, stopped);
  const { applyWorker, announce } = workers;

  /** 移した人（作業を頼まれたチャットの決まりに渡す形） */
  const moverOf = (t: TaskRow, actor: Actor, opts: SetStateOptions): WorkerMover =>
    actor === "ai" && opts.chatId !== undefined ? { actor, chatId: opts.chatId, underWorker: s.locks.underWorker(t, opts.chatId) } : { actor: "user", via: opts.via, chatId: opts.chatId ?? null };

  /**
   * レビュー中から移すときの抜け方（レビュー中でない・同じ状態なら null）。人のメニュー・元に戻すなど移し方の印のある操作は決まりに合わなければ断る。
   * AI は移す先で決め、回が始まる前に確認へ移すのは断る
   */
  function reviewLeave(t: TaskRow, to: TaskState, actor: Actor, via: TaskMoveVia | undefined): ReviewLeave | null {
    const side = reviewingSideOf(t.state);
    if (side === null || to === t.state) return null;
    const started = s.reviews.startedReview(t.id, side) !== undefined;
    const back = reviewBackOf(s.records.events.lastStateChange(t.id), t.state) ?? reviewFallbackBackOf(side);
    const blocked = actor === "user" && via !== undefined ? reviewExitBlockReason(t.state, to, via, { started, back }) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const leave = reviewLeaveOf(t.state, to, started, back, actor === "user" && via === "undo");
    if (leave?.kind === "not_started") throw new Invalid(AI_REVIEW_NOT_STARTED);
    return leave;
  }

  const closingBack = (t: TaskRow): TaskState | null => closingBackOf(t, () => s.records.events.stateChangesNewestFirst(t.id));

  /**
   * 完了へ入れるか（doneEntryBlockReason）。見るのは最後に着く状態だけで、レビューを中断して完了を通り、ほかの状態へ移るときは見ない。
   * leave は reviewLeave が決めた抜け方
   */
  function refuseDone(t: TaskRow, to: TaskState, opts: Pick<SetStateOptions, "via" | "closing">, leave: ReviewLeave | null): void {
    if (to !== "done" || t.state === to) return;
    const entry = (): DoneEntry => {
      if (opts.closing) return { by: "closing", from: t.state };
      if (leave?.kind === "interrupt" && leave.then === null) return { by: "interrupt", back: leave.back };
      return opts.via === "undo" ? { by: "undo", from: t.state, back: closingBack(t) } : { by: "other" };
    };
    const blocked = doneEntryBlockReason(entry());
    if (blocked !== null) throw new Invalid(blocked);
  }

  /**
   * 人の元に戻すボタン（via: undo）の決まり（レビュー中から中断して戻すのは reviewLeave が決める）。ほかは、片付けの知らせの出ている完了確認・完了・取消から、
   * 戻す先（［完了にしない］）へだけ戻せる。戻す先が青で、そこへ移した AI のチャットかその子孫が作業中なら、まだ動いている AI の作業と食い違うので
   * ロックと同じ知らせで断る（青でなければ、ロックのかからない状態から移すだけなので、いつでも戻せる）
   */
  function refuseUndo(t: TaskRow, to: TaskState, via: TaskMoveVia | undefined): void {
    if (via !== "undo") return;
    const back = closingBack(t);
    const blocked = undoBlockReason(t.state, to, via, back);
    if (blocked !== null) throw new Invalid(blocked);
    const lock = to === back ? s.locks.chatLockOf(to, t.cleanup_notice_chat_id) : null;
    if (lock !== null) throw new Conflict(lockMoveNotice(lock));
  }

  /** 片付けを通らずに取消へ移して取り消した再開を、タスクの記録に残す（状態はもう移っているので、書けなくても投げずに知らせまで進める） */
  function recordDropped(t: TaskRow, actor: Actor, result: ClosingResult | null): void {
    if (result === null) return;
    try {
      s.records.events.add(t.id, actor, { kind: "closing", to: "cancelled", result });
    } catch (err) {
      s.log.warn("取り消した再開をタスクの記録に残せませんでした", err);
    }
  }

  /** 人が移せるかを、何も変える前に確かめる（名前の変更と一緒に頼まれたとき、半分だけ変えないため。setState も同じ決まりで断る） */
  function checkMove(project: Project, number: number, to: TaskState, via: TaskMoveVia): void {
    const blocked = moveBlockReason(to, via);
    if (blocked !== null) throw new Invalid(blocked);
    const t = s.require(project, number);
    s.closing.refuse(t.id);
    if (t.state !== to) refuseLocked(t, "user", undefined, lockMoveNotice);
    refuseUndo(t, to, via);
    refuseDone(t, to, { via }, reviewLeave(t, to, "user", via));
  }

  /**
   * 状態を変える（人も AI も、どの状態からどの状態へも移せる。flow.ts）。人がメニュー・ドラッグで AI の番（青）の状態へ入るのと、完了確認の画面を通らずに完了へ入るのは断る（moveBlockReason・refuseDone）。
   * レビュー開始・完了・直す指摘の ☑ と修正の記録・ステップのリストは同じ IMMEDIATE トランザクションで記録し、
   * 既に同じ状態なら冪等に何もしない（同時操作や完了の再試行でレビュー回数を二重に増やさない）
   */
  async function move(project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions): Promise<{ row: TaskRow; endedWaits: EndedWait[] }> {
    // いまの状態によらない決まりなので、もうその状態にいても断る（移し方を取り違えた呼び出しを、何もせずに通さないため）
    const blocked = actor === "user" && opts.via !== undefined && !opts.closing ? moveBlockReason(to, opts.via) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const result = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (!opts.closing) s.closing.refuse(t.id);
        if (t.state === to) {
          const recorded = moves.recordInTx(t, opts.implWorkplace);
          return { row: recorded, changed: false, notify: recorded !== t, cancel: null, released: [], endedWaits: [] };
        }
        refuseLocked(t, actor, opts.chatId, lockMoveNotice);
        if (actor === "user") refuseUndo(t, to, opts.via);
        const leave = reviewLeave(t, to, actor, opts.via);
        refuseDone(t, to, opts, leave);
        // 取消の理由は省ける。取消にするときは、書いた理由（なければなし）にする
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        const entry = { actor, now: clock.iso(), reason, via: opts.via, implWorkplace: opts.implWorkplace, chatId: opts.chatId };
        const mover = moverOf(t, actor, opts);
        // 作業を頼まれたチャットと止まった作業の取り消しは、レビューを中断してから移すときも移す前の状態から見る（1 回の移し）。
        // AI がこのタスクの青の状態へ移した一続きの作業には印を付ける
        const settle = (row: TaskRow): { row: TaskRow; changed: boolean; notify: boolean; cancel: StoppedWorkPlan | null; released: TaskRow[]; endedWaits: EndedWait[] } => {
          if (mover.actor === "ai" && isAiTurnState(to)) stopped.mark(t.id, mover.chatId);
          const next = applyWorker(row, workerOnMove(t.state, to, mover), causeOf(actor, opts), entry.now);
          // 待っているタスクに「✓」を付けるのは、人が［完了にする］を押したときだけ（取消を元に戻す・レビューの中断で完了に戻ったのは、新しい完了ではない）
          const endedWaits = opts.closing && next.row.state === "done" ? endWaits(s, next.row, entry.now) : [];
          return { row: next.row, changed: true, notify: true, cancel: cancelPlanOf(t, next.row, mover), released: next.released, endedWaits };
        };
        if (leave?.kind !== "interrupt") return settle(moveInTx(t, to, entry).row);
        // 中断して入る前の状態へ戻してから移す（状態の履歴に 2 行。行き先が戻る先なら 1 行）。回は中断中にして、次に始めるときに見ていたものを比べる。
        // 戻すのは元に戻すのと同じなので、戻る先が修正の状態でも ☑ を付けず、修正の記録も作らない
        const side = reviewingSideOf(t.state);
        const open = side === null ? undefined : s.reviews.startedReview(t.id, side);
        if (open) s.reviews.setStatus(open.id, "interrupted");
        const back = moveInTx(t, leave.back, { ...entry, reason: null, via: "undo" }, leave.then === null ? null : "passing").row;
        return settle(leave.then === null ? back : moveInTx(back, leave.then, entry, t.state).row);
      },
      "immediate",
    );
    stopped.cancel(result.cancel);
    // 取消に着いたら、つないだチャットの待っている再開をやめる（作業中のものは除く。途中で取消を通っただけなら、ほかの状態に着いているのでやめない）
    if (result.changed && result.row.state === "cancelled") recordDropped(result.row, actor, s.closing.dropped(result.row, stopped.dropWaiting(s.chatsOf(project, result.row).map((c) => c.id))));
    announce(result.released);
    if (result.notify) await s.afterTaskChange(project, result.row, { chats: result.changed });
    return { row: result.row, endedWaits: result.endedWaits };
  }

  /** 状態を変える（決まりは move） */
  const setState = async (project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions = {}): Promise<TaskRow> => (await move(project, number, to, actor, opts)).row;

  /** 片付けの最後に完了へ移し、この完了で待ちが終わったほかのタスクを返す（［完了にする］だけが通る道） */
  const closeDone = async (project: Project, number: number): Promise<EndedWait[]> => (await move(project, number, "done", "user", { via: "menu", closing: true })).endedWaits;

  const { reserveRequest, setWorker, claimWorker, takeWorker, releaseRequest } = workers;
  return {
    setState,
    closeDone,
    checkMove,
    ...createStartMoves(s, clock, stopped, moves, workers, chats),
    ...createImplWorkplaceEdits(s, moves),
    reserveRequest,
    setWorker,
    claimWorker,
    takeWorker,
    releaseRequest,
  };
}
