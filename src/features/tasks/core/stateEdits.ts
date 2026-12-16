// タスクの状態変更とレビューの回・修正対象の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { aiCanMove, canMove, doneBlockReason, opensNewRound, proposalApplies, REVIEW_FIX_NEED_FINDINGS } from "@shared/tasks/flow";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { implWorkplacePatch, type TaskWorkplace, type TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { validateFixFindingIds } from "./findingEdits";
import type { TaskService } from "./service";

/** 状態変更の追加引数（押している最中の確かめ・取消理由・修正対象の指摘・レビューの作業場所・実装の作業場所） */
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

  /** 実行待ちにする（検討中で、実行のステップが 1 つ以上あるとき。ステップを確定して実行待ちへ） */
  async function confirm(project: Project, number: number, actor: Actor, opts: { except?: number } = {}): Promise<TaskRow> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== "considering") throw new Conflict("検討中のタスクだけを実行待ちにできます");
        if (s.tasks.runStepCount(t.id) === 0) throw new Invalid("実行のステップを 1 つ以上書いてから実行待ちにしてください");
        const now = clock.iso();
        const next = s.tasks.update(t.id, { state: "ready", steps_confirmed_at: now, state_changed_at: now });
        s.records.events.add(t.id, actor, { kind: "state", from: "considering", to: "ready", reason: null });
        staleProposals(next, opts.except);
        return next;
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
    return row;
  }

  /**
   * 状態を変える（人は canMove、AI は aiCanMove）。
   * レビュー開始・完了・修正対象選択・再レビュー要否は同じ IMMEDIATE トランザクションで記録し、
   * 既に同じ状態なら冪等に何もしない（同時操作や完了の再試行でレビュー回数を二重に増やさない）
   */
  async function setState(project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions = {}): Promise<TaskRow> {
    const initial = s.require(project, number);
    if (initial.state === "considering" && to === "ready" && actor === "user") return confirm(project, number, actor, opts);
    const result = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state === to) {
          let changed = false;
          if (to === "reviewing" && opts.workplace) {
            s.reviews.recordReviewWorkplace(t.id, opts.workplace);
            changed = true;
          }
          if ((to === "running" || to === "review_fixing") && opts.implWorkplace) {
            const patch = implWorkplacePatch(opts.implWorkplace);
            if (t.impl_workplace_kind !== patch.impl_workplace_kind || t.impl_worktree_path !== patch.impl_worktree_path) {
              const updated = s.tasks.update(t.id, patch);
              return { row: updated, changed: false, notify: true };
            }
          }
          return { row: t, changed: false, notify: changed };
        }
        if (!(actor === "user" ? canMove(t.state, to) : aiCanMove(t.state, to))) {
          throw new Invalid(`${TASK_STATE_LABELS[t.state]}から${TASK_STATE_LABELS[to]}には移せません`);
        }
        if (to === "done") {
          const blocked = doneBlockReason({ state: t.state, needs_re_review: t.needs_re_review, open_findings_count: s.reviews.findingSummaryOf(t.id).open });
          if (blocked) throw new Conflict(blocked);
        }
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        if (to === "cancelled" && !reason) throw new Invalid("取消の理由を書いてください");
        const fixIds = to === "review_fixing" ? (opts.fixFindingIds === undefined ? null : validateFixFindingIds(s, t, opts.fixFindingIds)) : null;
        if (to === "review_fixing" && fixIds === null) throw new Invalid(REVIEW_FIX_NEED_FINDINGS);

        const now = clock.iso();
        if (to === "reviewing") {
          s.reviews.startOrResumeReview(t.id, t.round, opts.workplace);
        } else if (t.state === "reviewing" && to === "confirming") {
          s.reviews.completeActiveReview(t.id, t.round, now);
          s.reviews.clearFixTargets(t.id);
        } else if (t.state === "reviewing") {
          s.reviews.cancelActiveReview(t.id);
        }
        if (fixIds !== null) {
          s.reviews.setFixTargets(t.id, fixIds);
          s.records.events.add(t.id, actor, { kind: "fix_targets_selected", count: fixIds.length });
        }
        if (to === "considering" || to === "done" || to === "cancelled") s.reviews.clearFixTargets(t.id);

        const nextNeedsReReview =
          t.state === "review_fixing" && to === "review_waiting"
            ? true
            : (t.state === "reviewing" && to === "confirming") || to === "considering" || to === "done"
              ? false
              : undefined;

        const row = s.tasks.update(t.id, {
          state: to,
          state_changed_at: now,
          ...(reason ? { cancel_reason: reason } : {}),
          ...(to === "considering" ? { steps_confirmed_at: null } : {}),
          ...(opensNewRound(t.state, to) ? { round: t.round + 1 } : {}),
          ...(nextNeedsReReview !== undefined ? { needs_re_review: nextNeedsReReview } : {}),
          ...((to === "running" || to === "review_fixing") && opts.implWorkplace ? implWorkplacePatch(opts.implWorkplace) : {}),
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

  /** 進行中のレビューの作業場所を更新する（レビュー中にチャットで続行したとき） */
  async function recordReviewWorkplace(project: Project, number: number, workplace: ReviewWorkplace): Promise<void> {
    const t = s.require(project, number);
    if (t.state !== "reviewing") return;
    s.reviews.startOrResumeReview(t.id, t.round, workplace);
    await s.afterTaskChange(project, t);
  }

  /** 実装中・指摘修正中の作業場所を記録・更新する（実行中/修正中の続ける・新規チャット開始後など。silent 時は控えと通知を出さない） */
  async function recordImplWorkplace(project: Project, number: number, workplace: TaskWorkplace, opts: { silent?: boolean } = {}): Promise<void> {
    const t = s.require(project, number);
    if (t.state !== "running" && t.state !== "review_fixing") return;
    const patch = implWorkplacePatch(workplace);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    const row = s.tasks.update(t.id, patch);
    if (!opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * チャット開始に伴う確認待ち → レビュー指摘修正中の仮確定（DB だけ原子的に更新し、チャット起動が確定したあとに finishFixStart で通知・控えを書く）。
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
        if (t.state !== "confirming") throw new Invalid(`${TASK_STATE_LABELS[t.state]}から${TASK_STATE_LABELS.review_fixing}には移せません`);
        const fixIds = validateFixFindingIds(s, t, fixFindingIds);
        const prevChangedAt = t.state_changed_at;
        const prevImplWorkplace = { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path };
        const now = clock.iso();
        s.reviews.setFixTargets(t.id, fixIds);
        const row = s.tasks.update(t.id, {
          state: "review_fixing",
          state_changed_at: now,
          ...(implWorkplace ? implWorkplacePatch(implWorkplace) : {}),
        });
        const targetEv = s.records.events.add(t.id, actor, { kind: "fix_targets_selected", count: fixIds.length });
        const stateEv = s.records.events.add(t.id, actor, { kind: "state", from: "confirming", to: "review_fixing", reason: null });
        return { row, prevChangedAt, prevImplWorkplace, eventIds: [targetEv, stateEv] };
      },
      "immediate",
    );
  }

  /** 指摘修正のチャット起動成功後に控えと SSE を反映する */
  async function finishFixStart(project: Project, row: TaskRow): Promise<void> {
    await s.afterTaskChange(project, row, { chats: true });
  }

  /** チャットの起動や送信に失敗したとき、直前の確認待ち → レビュー指摘修正中と対象選択イベント・実装作業場所を取り消す */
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
        if (t.state !== "review_fixing") return t;
        s.reviews.clearFixTargets(t.id);
        s.records.events.removeByIds(t.id, eventIds);
        return s.tasks.update(t.id, {
          state: "confirming",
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
