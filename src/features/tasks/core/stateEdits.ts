// タスクの状態変更とレビューの回・直す指摘の ☑ の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）。
// 状態を移すのは moveInTx の 1 か所で、入ったときに起きることは stateEntry.ts（どの移し方でも同じ。移しても何も消さない）。
// レビュー中から抜けるのは「終えて確認にする」と「中断して戻す」だけ（人は flow.ts の reviewExitBlockReason、AI は reviewRoundModel.ts の reviewLeaveOf）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { moveBlockReason, proposalApplies, reviewExitBlockReason } from "@shared/tasks/flow";
import { reviewFallbackBackOf, reviewingSideOf } from "@shared/tasks/reviews";
import type { Actor, TaskMoveVia } from "@shared/tasks/types";
import { implWorkplacePatch, type TaskWorkplace, type TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { validateFixFindingIds } from "./findingEdits";
import { AI_REVIEW_NOT_STARTED, reviewBackOf, reviewLeaveOf, type ReviewLeave } from "./reviewRoundModel";
import type { TaskService } from "./service";
import { enterState, type StateEntry } from "./stateEntry";

/** 状態変更の追加引数（押している最中の確かめ・人が移す道・取消理由（省ける）・直す指摘・実装の作業場所） */
export interface SetStateOptions {
  except?: number;
  /** 人が移す道（PATCH の via。頼むルートは start。AI のツールと、確かめを押して移すときは省く） */
  via?: TaskMoveVia;
  reason?: string | null;
  fixFindingIds?: readonly number[];
  implWorkplace?: TaskWorkplace | null;
}

/** 直しの開始を取り消すときに戻すもの（前の状態になった時刻・前の実装の作業場所・足した記録・新しく付けた ☑） */
export interface FixStartUndo {
  prevChangedAt: string;
  prevImplWorkplace: { kind: TaskWorkplaceKind | null; worktree_path: string | null };
  eventIds: number[];
  markedFixTargets: number[];
}

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

export function createStateEdits(s: TaskService, clock: Pick<Clock, "iso">) {
  const staleProposals = (row: TaskRow, except?: number): void =>
    void s.records.proposals.staleWhere({ taskId: row.id }, (p) => p.id !== except && !proposalApplies(p.payload, { task: row, candidate: null }));

  /**
   * 状態を移す（トランザクションの中で呼ぶ）。入ったときに起きること（stateEntry）を当て、状態の記録を残し、合わなくなった確かめを「済んでいます」にする。
   * 足した記録と新しく付けた ☑ も返す（直しの開始を取り消すときに戻す）
   */
  function moveInTx(t: TaskRow, to: TaskState, e: Omit<StateEntry, "from">, except?: number) {
    const entered = enterState(s, t, to, { ...e, from: t.state });
    const row = s.tasks.update(t.id, { state: to, state_changed_at: e.now, ...entered.patch });
    const moved = s.records.events.add(t.id, e.actor, { kind: "state", from: t.state, to, reason: e.reason });
    staleProposals(row, except);
    return { row, eventIds: [...entered.eventIds, moved], markedFixTargets: entered.markedFixTargets };
  }

  /**
   * レビュー中から移すときの抜け方（レビュー中でない・同じ状態なら null）。人のメニュー・元に戻すなど移し方の印のある操作は決まりに合わなければ断る。
   * AI と、移し方の印のない操作（確かめを押したとき）は移す先で決め、回が始まる前に確認へ移すのは断る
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

  /** 人が移せるかを、何も変える前に確かめる（名前の変更と一緒に頼まれたとき、半分だけ変えないため。setState も同じ決まりで断る） */
  function checkMove(project: Project, number: number, to: TaskState, via: TaskMoveVia): void {
    const blocked = moveBlockReason(to, via);
    if (blocked !== null) throw new Invalid(blocked);
    reviewLeave(s.require(project, number), to, "user", via);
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
          if ((to === "implementing" || to === "impl_review_fixing") && opts.implWorkplace) {
            const patch = implWorkplacePatch(opts.implWorkplace);
            if (t.impl_workplace_kind !== patch.impl_workplace_kind || t.impl_worktree_path !== patch.impl_worktree_path) {
              const updated = s.tasks.update(t.id, patch);
              return { row: updated, changed: false, notify: true };
            }
          }
          return { row: t, changed: false, notify: false };
        }
        const leave = reviewLeave(t, to, actor, opts.via);
        // 取消の理由は省ける。取消にするときは、書いた理由（なければなし）にする
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        // 直す指摘を選ばずに修正中へ入ったときは、入るときの ☑ の決まりに従う（stateEntry.ts）
        const fixIds = to === "impl_review_fixing" && opts.fixFindingIds !== undefined ? validateFixFindingIds(s, t, opts.fixFindingIds) : null;
        const entry = { actor, now: clock.iso(), reason, via: opts.via, fixIds, implWorkplace: opts.implWorkplace };
        if (leave?.kind !== "interrupt") return { row: moveInTx(t, to, entry, opts.except).row, changed: true, notify: true };
        // 中断して入る前の状態へ戻してから移す（状態の履歴に 2 行。行き先が戻る先なら 1 行）。回は中断中にして、次に始めるときに見ていたものを比べる。
        // 戻すのは元に戻すのと同じなので、戻る先が修正の状態でも ☑ を付けず、修正の記録も作らない
        const side = reviewingSideOf(t.state);
        const open = side === null ? undefined : s.reviews.startedReview(t.id, side);
        if (open) s.reviews.setStatus(open.id, "interrupted");
        const back = moveInTx(t, leave.back, { ...entry, reason: null, via: "undo", fixIds: null }, opts.except).row;
        return { row: leave.then === null ? back : moveInTx(back, leave.then, entry, opts.except).row, changed: true, notify: true };
      },
      "immediate",
    );
    if (result.notify) await s.afterTaskChange(project, result.row, { chats: result.changed });
    return result.row;
  }

  /** 実装中・実装後レビュー修正中の作業場所を記録・更新する（実装中/修正中の続ける・新規チャット開始後など。silent 時は控えと通知を出さない） */
  async function recordImplWorkplace(project: Project, number: number, workplace: TaskWorkplace, opts: { silent?: boolean } = {}): Promise<void> {
    const t = s.require(project, number);
    if (t.state !== "implementing" && t.state !== "impl_review_fixing") return;
    const patch = implWorkplacePatch(workplace);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    const row = s.tasks.update(t.id, patch);
    if (!opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * チャット開始に伴う実装後レビュー確認 → 実装後レビュー修正中の仮確定（DB だけ原子的に更新し、チャット起動が確定したあとに finishFixStart で通知・控えを書く）。
   * 入ったときに起きることは setState と同じ。チャット起動前に失敗した場合は rollbackFixStart で undo を戻す
   */
  function startFix(project: Project, number: number, fixFindingIds: readonly number[], actor: Actor, implWorkplace?: TaskWorkplace | null): { row: TaskRow; undo: FixStartUndo } {
    return tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "impl_review_checking") throw new Invalid(`${TASK_STATE_LABELS[t.state]}からは、指摘を選んで${TASK_STATE_LABELS.impl_review_fixing}を始められません`);
        const fixIds = validateFixFindingIds(s, t, fixFindingIds);
        const prev = { prevChangedAt: t.state_changed_at, prevImplWorkplace: { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path } };
        const moved = moveInTx(t, "impl_review_fixing", { actor, now: clock.iso(), reason: null, fixIds, implWorkplace });
        return { row: moved.row, undo: { ...prev, eventIds: moved.eventIds, markedFixTargets: moved.markedFixTargets } };
      },
      "immediate",
    );
  }

  /** 指摘修正のチャット起動成功後に控えと SSE を反映する */
  async function finishFixStart(project: Project, row: TaskRow): Promise<void> {
    await s.afterTaskChange(project, row, { chats: true });
  }

  /**
   * チャットの起動や送信に失敗したとき、直しの開始を取り消す（実装後レビュー確認へ戻し、足した記録・新しく付けた ☑・実装の作業場所を戻す）。
   * 前から付いていた ☑ は外さない（始める前の様子へ戻すだけ）。入ったときに作った・確定したステップのリストと完了条件の印は残す
   * （空のリストは次に入ったときに使い回し、確定と印は書き換えを止めない記録なので）
   */
  async function rollbackFixStart(project: Project, number: number, undo: FixStartUndo): Promise<void> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "impl_review_fixing") return t;
        s.reviews.unmarkFixTargets(t.id, undo.markedFixTargets);
        s.records.events.removeByIds(t.id, undo.eventIds);
        return s.tasks.update(t.id, {
          state: "impl_review_checking",
          state_changed_at: undo.prevChangedAt,
          impl_workplace_kind: undo.prevImplWorkplace.kind,
          impl_worktree_path: undo.prevImplWorkplace.worktree_path,
        });
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
  }

  return { setState, checkMove, recordImplWorkplace, startFix, finishFixStart, rollbackFixStart };
}
