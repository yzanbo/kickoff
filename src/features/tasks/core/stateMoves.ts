// 状態を移す道（人と AI の setState・頼むボタンの startMove・実装の作業場所の記録）が共通に使う部品。どれもトランザクションの中で呼ぶ。
// 状態を移すのは moveInTx の 1 か所で、入ったときに起きることは stateEntry.ts（どの移し方でも同じ。移しても何も消さない）。
// 片付けの知らせの印も、移すたびに moveInTx で決め直す（closing/closingModel.ts）
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import { proposalApplies } from "@shared/tasks/flow";
import type { TaskLock } from "@shared/tasks/lock";
import type { Actor } from "@shared/tasks/types";
import { IMPL_WORK_STATES, implWorkplacePatch, type TaskWorkplace } from "@shared/tasks/workplace";
import { Conflict } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { closingMarkOnMove } from "./closing/closingModel";
import { aiLockRefusal } from "./lockModel";
import type { TaskService } from "./service";
import { enterState, type StateEntry } from "./stateEntry";
import { waitsMarkOnMove } from "./waitModel";

export type TaskStateMoves = ReturnType<typeof createStateMoves>;

export function createStateMoves(s: TaskService) {
  const staleProposals = (row: TaskRow): void => void s.records.proposals.staleWhere({ taskId: row.id }, (p) => !proposalApplies(p.payload, { task: row, candidate: null }));

  /** ロック中の青の状態から、人とほかのチャットの AI が移す・頼むのを断る（作業を頼まれたチャットとその子孫の AI は通す。notice = 人への知らせ） */
  const refuseLocked = (t: TaskRow, actor: Actor, chatId: number | undefined, notice: (lock: TaskLock) => string): void => {
    if (!isAiTurnState(t.state)) return;
    const lock = s.locks.lockOf(t);
    if (lock === null || (actor === "ai" && chatId !== undefined && s.locks.underWorker(t, chatId))) return;
    throw new Conflict(actor === "ai" ? aiLockRefusal(lock) : notice(lock));
  };

  /** 実装・修正の状態なら、実装の作業場所を記録した行（同じなら書かない） */
  const recordInTx = (t: TaskRow, workplace: TaskWorkplace | null | undefined): TaskRow => {
    if (!workplace || !IMPL_WORK_STATES.includes(t.state)) return t;
    const patch = implWorkplacePatch(workplace);
    return t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path ? t : s.tasks.update(t.id, patch);
  };

  /**
   * 状態を移す。入ったときに起きること（stateEntry）を当て、状態の記録を残し、合わなくなった確かめを「済んでいます」にする。
   * 片付けの知らせの印は、AI が完了確認・取消へ入ったら付け、ほかの移しでは消す。完了待ちの「✓」は、完了・取消になったか実装を新しく始めたら消す
   * （leaving = レビューを中断して 2 回で移すとき。"passing" は 1 回目で、完了を通るだけなら「✓」を消さない。2 回目にはレビューしていた状態を渡し、そこから移したものとしても見る
   * （戻る先が完了だと、実装の前から新しく始めたことが分からないため））。足した記録も返す（頼むボタンで移したのを取り消すときに消す）
   */
  function moveInTx(t: TaskRow, to: TaskState, e: Omit<StateEntry, "from">, leaving: "passing" | TaskState | null = null) {
    const waitsMark = leaving === "passing" ? {} : { ...waitsMarkOnMove(t.state, to, e.via), ...(leaving === null ? {} : waitsMarkOnMove(leaving, to, e.via)) };
    const entered = enterState(s, t, to, { ...e, from: t.state });
    const row = s.tasks.update(t.id, { state: to, state_changed_at: e.now, ...entered.patch, ...closingMarkOnMove(to, e), ...waitsMark });
    const moved = s.records.events.add(t.id, e.actor, { kind: "state", from: t.state, to, reason: e.reason });
    staleProposals(row);
    return { row, eventIds: [moved] };
  }

  return { refuseLocked, recordInTx, moveInTx };
}
