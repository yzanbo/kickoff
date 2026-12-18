// タスクの状態変更とレビューの回・修正対象の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { proposalApplies } from "@shared/tasks/flow";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { implWorkplacePatch, type TaskWorkplace, type TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { validateFixFindingIds } from "./findingEdits";
import type { TaskService } from "./service";

/** 状態変更の追加引数（押している最中の確かめ・取消理由（省ける）・修正対象の指摘・レビューの作業場所・実装の作業場所） */
export interface SetStateOptions {
  except?: number;
  reason?: string | null;
  fixFindingIds?: readonly number[];
  workplace?: ReviewWorkplace | null;
  implWorkplace?: TaskWorkplace | null;
}

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

export function createStateEdits(s: TaskService, clock: Pick<Clock, "iso">) {
  const staleProposals = (row: TaskRow, except?: number): void =>
    void s.records.proposals.staleWhere({ taskId: row.id }, (p) => p.id !== except && !proposalApplies(p.payload, { task: row, candidate: null }));

  /** 実装待ちにする（仕様作成で、実行のステップが 1 つ以上あるとき。ステップを確定して実装待ちへ） */
  async function confirm(project: Project, number: number, actor: Actor, opts: { except?: number } = {}): Promise<TaskRow> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "spec_writing") throw new Conflict("仕様作成のタスクだけを、ステップを確定して実装待ちにできます");
        if (s.tasks.runStepCount(t.id) === 0) throw new Invalid("実行のステップを 1 つ以上書いてから実装待ちにしてください");
        const now = clock.iso();
        const next = s.tasks.update(t.id, { state: "impl_waiting", steps_confirmed_at: now, state_changed_at: now });
        s.records.events.add(t.id, actor, { kind: "state", from: "spec_writing", to: "impl_waiting", reason: null });
        staleProposals(next, opts.except);
        return next;
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
    return row;
  }

  /**
   * 状態を変える（人も AI も、どの状態からどの状態へも移せる。flow.ts）。人が仕様作成から実装待ちへ移すときは、ステップを確定する（confirm）。
   * レビュー開始・完了・修正対象選択は同じ IMMEDIATE トランザクションで記録し、
   * 既に同じ状態なら冪等に何もしない（同時操作や完了の再試行でレビュー回数を二重に増やさない）
   */
  async function setState(project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions = {}): Promise<TaskRow> {
    const initial = s.require(project, number);
    if (initial.state === "spec_writing" && to === "impl_waiting" && actor === "user") return confirm(project, number, actor, opts);
    const result = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state === to) {
          let changed = false;
          if (to === "impl_reviewing" && opts.workplace) {
            s.reviews.recordReviewWorkplace(t.id, opts.workplace);
            changed = true;
          }
          if ((to === "implementing" || to === "impl_review_fixing") && opts.implWorkplace) {
            const patch = implWorkplacePatch(opts.implWorkplace);
            if (t.impl_workplace_kind !== patch.impl_workplace_kind || t.impl_worktree_path !== patch.impl_worktree_path) {
              const updated = s.tasks.update(t.id, patch);
              return { row: updated, changed: false, notify: true };
            }
          }
          return { row: t, changed: false, notify: changed };
        }
        // 取消の理由は省ける。取消にするときは、書いた理由（なければなし）にする（前の取消の理由を、この取消の理由に見せないため）
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        // 直す指摘を選ばずに修正中へ入ったときは、選んだ指摘（修正対象）を変えない
        const fixIds = to === "impl_review_fixing" && opts.fixFindingIds !== undefined ? validateFixFindingIds(s, t, opts.fixFindingIds) : null;

        const now = clock.iso();
        if (to === "impl_reviewing") {
          s.reviews.startOrResumeReview(t.id, t.round, opts.workplace);
        } else if (t.state === "impl_reviewing" && to === "impl_review_checking") {
          s.reviews.completeActiveReview(t.id, t.round, now);
          s.reviews.clearFixTargets(t.id);
        } else if (t.state === "impl_reviewing") {
          s.reviews.cancelActiveReview(t.id);
        }
        if (fixIds !== null) {
          s.reviews.setFixTargets(t.id, fixIds);
          s.records.events.add(t.id, actor, { kind: "fix_targets_selected", count: fixIds.length });
        }
        if (to === "spec_writing" || to === "done" || to === "cancelled") s.reviews.clearFixTargets(t.id);

        const row = s.tasks.update(t.id, {
          state: to,
          state_changed_at: now,
          ...(to === "cancelled" ? { cancel_reason: reason } : {}),
          ...(to === "spec_writing" ? { steps_confirmed_at: null } : {}),
          ...((to === "implementing" || to === "impl_review_fixing") && opts.implWorkplace ? implWorkplacePatch(opts.implWorkplace) : {}),
        });
        s.records.events.add(t.id, actor, { kind: "state", from: t.state, to, reason });
        staleProposals(row, opts.except);
        return { row, changed: true, notify: true };
      },
      "immediate",
    );
    if (result.notify) await s.afterTaskChange(project, result.row, { chats: result.changed });
    return result.row;
  }

  /** 進行中のレビューの作業場所を更新する（実装後レビュー中にチャットで続行したとき） */
  async function recordReviewWorkplace(project: Project, number: number, workplace: ReviewWorkplace): Promise<void> {
    const t = s.require(project, number);
    if (t.state !== "impl_reviewing") return;
    s.reviews.startOrResumeReview(t.id, t.round, workplace);
    await s.afterTaskChange(project, t);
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
   * チャット起動前に失敗した場合は rollbackFixStart で直前イベント・実装作業場所ごと戻す
   */
  function startFix(
    project: Project,
    number: number,
    fixFindingIds: readonly number[],
    actor: Actor,
    implWorkplace?: TaskWorkplace | null,
  ): { row: TaskRow; prevChangedAt: string; prevImplWorkplace: { kind: TaskWorkplaceKind | null; worktree_path: string | null }; eventIds: number[] } {
    return tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "impl_review_checking") throw new Invalid(`${TASK_STATE_LABELS[t.state]}からは、指摘を選んで${TASK_STATE_LABELS.impl_review_fixing}を始められません`);
        const fixIds = validateFixFindingIds(s, t, fixFindingIds);
        const prevChangedAt = t.state_changed_at;
        const prevImplWorkplace = { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path };
        const now = clock.iso();
        s.reviews.setFixTargets(t.id, fixIds);
        const row = s.tasks.update(t.id, {
          state: "impl_review_fixing",
          state_changed_at: now,
          ...(implWorkplace ? implWorkplacePatch(implWorkplace) : {}),
        });
        const targetEv = s.records.events.add(t.id, actor, { kind: "fix_targets_selected", count: fixIds.length });
        const stateEv = s.records.events.add(t.id, actor, { kind: "state", from: "impl_review_checking", to: "impl_review_fixing", reason: null });
        return { row, prevChangedAt, prevImplWorkplace, eventIds: [targetEv, stateEv] };
      },
      "immediate",
    );
  }

  /** 指摘修正のチャット起動成功後に控えと SSE を反映する */
  async function finishFixStart(project: Project, row: TaskRow): Promise<void> {
    await s.afterTaskChange(project, row, { chats: true });
  }

  /** チャットの起動や送信に失敗したとき、直前の実装後レビュー確認 → 実装後レビュー修正中と対象選択イベント・実装作業場所を取り消す */
  async function rollbackFixStart(
    project: Project,
    number: number,
    prevChangedAt: string,
    eventIds: readonly number[] = [],
    prevImplWorkplace?: { kind: TaskWorkplaceKind | null; worktree_path: string | null },
  ): Promise<void> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "impl_review_fixing") return t;
        s.reviews.clearFixTargets(t.id);
        s.records.events.removeByIds(t.id, eventIds);
        return s.tasks.update(t.id, {
          state: "impl_review_checking",
          state_changed_at: prevChangedAt,
          ...(prevImplWorkplace ? { impl_workplace_kind: prevImplWorkplace.kind, impl_worktree_path: prevImplWorkplace.worktree_path } : {}),
        });
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
  }

  return { confirm, setState, recordReviewWorkplace, recordImplWorkplace, startFix, finishFixStart, rollbackFixStart };
}
