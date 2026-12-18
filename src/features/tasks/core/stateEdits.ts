// タスクの状態変更とレビューの回・直す指摘の ☑ の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）。
// 状態を移すのは moveInTx の 1 か所で、入ったときに起きることは stateEntry.ts（どの移し方でも同じ。移しても何も消さない）。
// レビュー中から抜けるのは「終えて確認にする」と「中断して戻す」だけ（人は flow.ts の reviewExitBlockReason、AI は reviewRoundModel.ts の reviewLeaveOf）。
// 作業を頼まれたチャットといまの依頼の番号は、移すのと同じトランザクションで決め（workerModel.ts・workerEdits.ts）、ロック中（locks.ts）は人とほかのチャットの AI の移し・頼むボタンを断る。
// 青の状態から人か外の AI が移した・作業を頼まれたチャットが入れ替わったら、確定したあとで前のチャットとその子孫の止まった作業を取り消す（stoppedWork.ts）。
// 片付けの知らせの印も、移すたびに moveInTx で決め直す（cleanupModel.ts）
import type { Project } from "@shared/projects/types";
import { isAiTurnState, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { checkedFixIdsOf, NO_FIX_CHECKS } from "@shared/tasks/findings";
import { moveBlockReason, proposalApplies, reviewExitBlockReason, undoBlockReason } from "@shared/tasks/flow";
import { lockAskNotice, lockMoveNotice, type TaskLock } from "@shared/tasks/lock";
import { TASK_PROMPT_KIND_LABELS, type TaskPromptKind } from "@shared/tasks/prompts";
import { reviewFallbackBackOf, reviewingSideOf } from "@shared/tasks/reviews";
import { isFixButton, startButtonOf } from "@shared/tasks/startButtons";
import type { Actor, TaskMoveVia } from "@shared/tasks/types";
import { IMPL_WORK_STATES, implWorkplacePatch, type TaskWorkplace, type TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import type { TaskRow } from "./db/tasks";
import { cleanupBackOf, cleanupMarkOnMove } from "./cleanupModel";
import { aiLockRefusal } from "./lockModel";
import { AI_REVIEW_NOT_STARTED, reviewBackOf, reviewLeaveOf, type ReviewLeave } from "./reviewRoundModel";
import type { TaskService } from "./service";
import { enterState, type StateEntry } from "./stateEntry";
import type { TaskStoppedWork } from "./stoppedWork";
import { cancelPlanOf, type StoppedWorkPlan } from "./stoppedWorkModel";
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
  /** 新しいチャットで頼むボタンで頼んだ依頼の番号（いまの番号にする。省けば、人の移しは消し、AI の移しは作業を頼まれたチャットが替わったら消す） */
  request?: number;
}

/** 頼むボタンで移したのを取り消すときに戻すもの（移す前と後の状態・前の状態になった時刻・前の実装の作業場所・足した記録） */
export interface StartMoveUndo {
  from: TaskState;
  to: TaskState;
  prevChangedAt: string;
  prevImplWorkplace: { kind: TaskWorkplaceKind | null; worktree_path: string | null };
  /** 頼む前の作業を頼まれたチャットと、そのチャットになった時刻・いまの依頼の番号（出した番号は戻さない） */
  prevWorker: { id: number | null; at: string | null; request: number | null };
  eventIds: number[];
}

/** そのボタンで頼めないときの文（画面の古い状態で押した・ほかで状態が変わった） */
export const cannotAskWith = (state: TaskState, kind: TaskPromptKind): string => `${TASK_STATE_LABELS[state]}のタスクには「${TASK_PROMPT_KIND_LABELS[kind]}」で頼めません`;

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

/** 移したきっかけ（いまの依頼の番号の決まりに渡す形） */
const causeOf = (actor: Actor, opts: SetStateOptions): RequestCause =>
  opts.request !== undefined ? { kind: "button", request: opts.request } : actor === "user" ? { kind: "user" } : { kind: "ai" };

export function createStateEdits(s: TaskService, clock: Pick<Clock, "iso">, stopped: TaskStoppedWork) {
  const staleProposals = (row: TaskRow): void => void s.records.proposals.staleWhere({ taskId: row.id }, (p) => !proposalApplies(p.payload, { task: row, candidate: null }));

  const workers = createWorkerEdits(s, clock, stopped);
  const { applyWorker } = workers;

  /** ロック中の青の状態から、人とほかのチャットの AI が移す・頼むのを断る（作業を頼まれたチャットとその子孫の AI は通す。notice = 人への知らせ） */
  const refuseLocked = (t: TaskRow, actor: Actor, chatId: number | undefined, notice: (lock: TaskLock) => string): void => {
    if (!isAiTurnState(t.state)) return;
    const lock = s.locks.lockOf(t);
    if (lock === null || (actor === "ai" && chatId !== undefined && s.locks.underWorker(t, chatId))) return;
    throw new Conflict(actor === "ai" ? aiLockRefusal(lock) : notice(lock));
  };

  /** 移した人（作業を頼まれたチャットの決まりに渡す形） */
  const moverOf = (t: TaskRow, actor: Actor, opts: SetStateOptions): WorkerMover =>
    actor === "ai" && opts.chatId !== undefined ? { actor, chatId: opts.chatId, underWorker: s.locks.underWorker(t, opts.chatId) } : { actor: "user", via: opts.via, chatId: opts.chatId ?? null };

  /** 実装・直しの状態なら、実装の作業場所を記録した行（トランザクションの中で呼ぶ。同じなら書かない） */
  const recordInTx = (t: TaskRow, workplace: TaskWorkplace | null | undefined): TaskRow => {
    if (!workplace || !IMPL_WORK_STATES.includes(t.state)) return t;
    const patch = implWorkplacePatch(workplace);
    return t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path ? t : s.tasks.update(t.id, patch);
  };

  /**
   * 状態を移す（トランザクションの中で呼ぶ）。入ったときに起きること（stateEntry）を当て、状態の記録を残し、合わなくなった確かめを「済んでいます」にする。
   * 片付けの知らせは、AI が完了・取消へ入ったら出し、ほかの移しでは消す。足した記録も返す（頼むボタンで移したのを取り消すときに消す）
   */
  function moveInTx(t: TaskRow, to: TaskState, e: Omit<StateEntry, "from">) {
    const entered = enterState(s, t, to, { ...e, from: t.state });
    const row = s.tasks.update(t.id, { state: to, state_changed_at: e.now, ...entered.patch, ...cleanupMarkOnMove(to, e) });
    const moved = s.records.events.add(t.id, e.actor, { kind: "state", from: t.state, to, reason: e.reason });
    staleProposals(row);
    return { row, eventIds: [moved] };
  }

  /**
   * レビュー中から移すときの抜け方（レビュー中でない・同じ状態なら null）。人のメニュー・元に戻すなど移し方の印のある操作は決まりに合わなければ断る。
   * AI は移す先で決め、回が始まる前に確認へ移すのは断る
   */
  function reviewLeave(t: TaskRow, to: TaskState, actor: Actor, via: TaskMoveVia | undefined): ReviewLeave | null {
    const side = reviewingSideOf(t.state);
    if (side === null || to === t.state) return null;
    const started = s.reviews.startedReview(t.id, side) !== undefined;
    const back = reviewBackOf(s.records.events.stateChanges(t.id).at(-1), t.state) ?? reviewFallbackBackOf(side);
    const blocked = actor === "user" && via !== undefined ? reviewExitBlockReason(t.state, to, via, { started, back }) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const leave = reviewLeaveOf(t.state, to, started, back, actor === "user" && via === "undo");
    if (leave?.kind === "not_started") throw new Invalid(AI_REVIEW_NOT_STARTED);
    return leave;
  }

  /**
   * 人の元に戻すボタン（via: undo）の決まり（レビュー中から中断して戻すのは reviewLeave が決める）。ほかは、片付けの知らせの出ている完了・取消から、
   * 戻す先（［完了にしない］）へだけ戻せる。戻す先が青で、完了・取消にした AI のチャットかその子孫が作業中なら、まだ動いている AI の作業と食い違うので
   * ロックと同じ知らせで断る（青でなければ、ロックのかからない完了・取消から移すだけなので、いつでも戻せる）
   */
  function refuseUndo(t: TaskRow, to: TaskState, via: TaskMoveVia | undefined): void {
    if (via !== "undo") return;
    const back = cleanupBackOf(t, () => s.records.events.stateChanges(t.id).at(-1));
    const blocked = undoBlockReason(t.state, to, via, back);
    if (blocked !== null) throw new Invalid(blocked);
    const lock = to === back ? s.locks.chatLockOf(to, t.cleanup_notice_chat_id) : null;
    if (lock !== null) throw new Conflict(lockMoveNotice(lock));
  }

  /** 人が移せるかを、何も変える前に確かめる（名前の変更と一緒に頼まれたとき、半分だけ変えないため。setState も同じ決まりで断る） */
  function checkMove(project: Project, number: number, to: TaskState, via: TaskMoveVia): void {
    const blocked = moveBlockReason(to, via);
    if (blocked !== null) throw new Invalid(blocked);
    const t = s.require(project, number);
    if (t.state !== to) refuseLocked(t, "user", undefined, lockMoveNotice);
    refuseUndo(t, to, via);
    reviewLeave(t, to, "user", via);
  }

  /**
   * 状態を変える（人も AI も、どの状態からどの状態へも移せる。flow.ts）。人がメニュー・ドラッグで AI の番（青）の状態へ入るのは断る（moveBlockReason）。
   * レビュー開始・完了・直す指摘の ☑ と修正の記録・ステップのリストは同じ IMMEDIATE トランザクションで記録し、
   * 既に同じ状態なら冪等に何もしない（同時操作や完了の再試行でレビュー回数を二重に増やさない）
   */
  async function setState(project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions = {}): Promise<TaskRow> {
    // いまの状態によらない決まりなので、もうその状態にいても断る（移し方を取り違えた呼び出しを、何もせずに通さないため）
    const blocked = actor === "user" && opts.via !== undefined ? moveBlockReason(to, opts.via) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const result = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state === to) {
          const recorded = recordInTx(t, opts.implWorkplace);
          return { row: recorded, changed: false, notify: recorded !== t, cancel: null };
        }
        refuseLocked(t, actor, opts.chatId, lockMoveNotice);
        if (actor === "user") refuseUndo(t, to, opts.via);
        const leave = reviewLeave(t, to, actor, opts.via);
        // 取消の理由は省ける。取消にするときは、書いた理由（なければなし）にする
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        const entry = { actor, now: clock.iso(), reason, via: opts.via, implWorkplace: opts.implWorkplace, chatId: opts.chatId };
        const mover = moverOf(t, actor, opts);
        // 作業を頼まれたチャットと止まった作業の取り消しは、レビューを中断してから移すときも移す前の状態から見る（1 回の移し）。
        // AI がこのタスクの青の状態へ移した一続きの作業には印を付ける
        const settle = (row: TaskRow): { row: TaskRow; changed: boolean; notify: boolean; cancel: StoppedWorkPlan | null } => {
          if (mover.actor === "ai" && isAiTurnState(to)) stopped.mark(t.id, mover.chatId);
          const next = applyWorker(row, workerOnMove(t.state, to, mover), causeOf(actor, opts), entry.now);
          return { row: next, changed: true, notify: true, cancel: cancelPlanOf(t, next, mover) };
        };
        if (leave?.kind !== "interrupt") return settle(moveInTx(t, to, entry).row);
        // 中断して入る前の状態へ戻してから移す（状態の履歴に 2 行。行き先が戻る先なら 1 行）。回は中断中にして、次に始めるときに見ていたものを比べる。
        // 戻すのは元に戻すのと同じなので、戻る先が修正の状態でも ☑ を付けず、修正の記録も作らない
        const side = reviewingSideOf(t.state);
        const open = side === null ? undefined : s.reviews.startedReview(t.id, side);
        if (open) s.reviews.setStatus(open.id, "interrupted");
        const back = moveInTx(t, leave.back, { ...entry, reason: null, via: "undo" }).row;
        return settle(leave.then === null ? back : moveInTx(back, leave.then, entry).row);
      },
      "immediate",
    );
    stopped.cancel(result.cancel);
    if (result.notify) await s.afterTaskChange(project, result.row, { chats: result.changed });
    return result.row;
  }

  /**
   * 実装の作業場所を、頼んだチャットの作業場所で記録・更新する（実装・直しのステップ作成と作業中だけ。［実行する］・［実装後レビュー指摘を直す］・
   * 実装中と実装後レビュー修正中の［続ける］で頼んだとき。silent 時は控えと通知を出さない）
   */
  async function recordImplWorkplace(project: Project, number: number, workplace: TaskWorkplace, opts: { silent?: boolean } = {}): Promise<void> {
    const t = s.require(project, number);
    const row = recordInTx(t, workplace);
    if (row !== t && !opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * 人が実装の作業場所の記録を書き換える（実装後レビューの頼む先の［実装の作業場所をここにする］と、記録を確かめられないときに新しいチャットで選んだ作業場所）。
   * 記録と実際の作業場所がずれたのを人が直すので、状態を問わず書き換える（頼むボタンの recordImplWorkplace は実装・直しの状態だけ）。
   * ワークツリーは、このプロジェクトのいまあって使えるものだけ（ほかは 400、フォルダがなければ 404。requireWorktree）。本体のパスは本体として記録する
   */
  async function setImplWorkplace(project: Project, number: number, workplace: TaskWorkplace): Promise<void> {
    s.require(project, number);
    const found = workplace.kind === "worktree" ? await requireWorktree(project.repo_path, workplace.worktree_path ?? undefined) : null;
    const patch = implWorkplacePatch(found && !found.main ? { kind: "worktree", worktree_path: found.path } : { kind: "main", worktree_path: null });
    // ワークツリーの一覧を読んでいる間に変わっていることがあるので、読み直してから比べる
    const t = s.require(project, number);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    await s.afterTaskChange(project, s.tasks.update(t.id, patch));
  }

  /** 頼むボタンで頼めるかを、チャットを作る前に確かめる（ロック中の［続ける］を断る。startMove も同じ決まりで断る） */
  function checkAsk(project: Project, number: number): void {
    refuseLocked(s.require(project, number), "user", undefined, lockAskNotice);
  }

  /**
   * 頼むボタンで、チャットに送る前に状態を移し（移す先のないボタン（［続ける］）は移さない）、頼んだチャット（chatId。新しいチャットで作る前なら null で、
   * つないだあとに setWorker）を作業を頼まれたチャットにし、新しい依頼の番号（request。送る依頼の印に入れる）をいまの番号にする。
   * DB だけを原子的に書き、送れたら finishStartMove で控えと知らせを出し（青の状態の［続ける］でほかのチャットを選んだら、cancel で前のチャットとその子孫の
   * 止まった作業も取り消す。送れなければ取り消さない）、送れなければ rollbackStartMove で戻す。
   * いまの状態にそのボタンがなければ断り、ロック中も断る。直すボタンは、直す範囲の ☑ が 0 件なら移さずに断る（直すのは ☑ の付いた指摘だけ。
   * チャットで頼まれたときの自動の ☑ は、入るときの決まりのまま）。入ったときに起きることは setState と同じ。implWorkplace は実装・直しの状態で記録する
   */
  function startMove(
    project: Project,
    number: number,
    kind: TaskPromptKind,
    actor: Actor,
    opts: { chatId: number | null; implWorkplace?: TaskWorkplace | null },
  ): { row: TaskRow; request: number; undo: StartMoveUndo; cancel: StoppedWorkPlan | null } {
    return tx(
      s.db,
      () => {
        const t = s.require(project, number);
        const button = startButtonOf(t.state, kind);
        if (button === null) throw new Conflict(cannotAskWith(t.state, kind));
        refuseLocked(t, "user", undefined, lockAskNotice);
        if (isFixButton(t.state, kind) && checkedFixIdsOf(t.state, s.reviews.listFindings(t.id)).length === 0) throw new Conflict(NO_FIX_CHECKS);
        const to = button.moveTo ?? t.state;
        const now = clock.iso();
        const prev = { from: t.state, to, prevChangedAt: t.state_changed_at, prevImplWorkplace: { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path } };
        const moved = button.moveTo !== null ? moveInTx(t, to, { actor, now, reason: null, via: "start", implWorkplace: opts.implWorkplace }) : { row: recordInTx(t, opts.implWorkplace), eventIds: [] };
        const issued = workers.issueRequest(moved.row);
        const request = issued.last_request_number;
        const row = applyWorker(issued, workerOnMove(t.state, to, { actor: "user", via: "start", chatId: opts.chatId }), { kind: "button", request }, now);
        const undo = { ...prev, prevWorker: { id: t.worker_chat_id, at: t.worker_chat_at, request: t.request_number }, eventIds: moved.eventIds };
        return { row, request, undo, cancel: cancelPlanOf(t, row, { actor: "user" }) };
      },
      "immediate",
    );
  }

  /** 頼むボタンで移したあと、チャットを始められたら止まった作業を取り消し（startMove の cancel）、控えと SSE を反映する */
  async function finishStartMove(project: Project, row: TaskRow, cancel: StoppedWorkPlan | null = null): Promise<void> {
    stopped.cancel(cancel);
    await s.afterTaskChange(project, row, { chats: true });
  }

  /**
   * チャットの起動や送信に失敗したとき、頼むボタンで移したのを取り消す（移す前の状態へ戻し、足した記録・実装の作業場所・作業を頼まれたチャットといまの依頼の番号を戻す。
   * 出した番号は戻さない。その間にほかで移していれば何もしない）。
   * 入ったときに作った・確定したステップのリストと完了条件の印・修正の記録は残す（空のリストと記録は次に入ったときに使い回し、確定と印は書き換えを止めない記録なので）
   */
  async function rollbackStartMove(project: Project, number: number, undo: StartMoveUndo): Promise<void> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== undo.to) return t;
        s.records.events.removeByIds(t.id, undo.eventIds);
        return s.tasks.update(t.id, {
          state: undo.from,
          state_changed_at: undo.prevChangedAt,
          impl_workplace_kind: undo.prevImplWorkplace.kind,
          impl_worktree_path: undo.prevImplWorkplace.worktree_path,
          worker_chat_id: undo.prevWorker.id,
          worker_chat_at: undo.prevWorker.at,
          request_number: undo.prevWorker.request,
        });
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
  }

  const { reserveRequest, setWorker, claimWorker, releaseRequest } = workers;
  return { setState, checkMove, checkAsk, recordImplWorkplace, setImplWorkplace, startMove, finishStartMove, rollbackStartMove, reserveRequest, setWorker, claimWorker, releaseRequest };
}
