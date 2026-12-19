// レビューの回を始める・続ける・新しい回にする（記録は側ごと）。回を始めるのは、AI が実際にレビューを始めたとき（頼んだ依頼が送られたとき・
// AI がツールでレビュー中へ移したとき）と、回が始まる前に AI がレビューの作業の書き込みをしたとき。状態に入っただけでは始めない
// （送信待ちのあいだに直した分も、始めるときに見ていたものの記録に入れるため）。続けるか新しい回にするかは reviewRoundModel.ts の beginPlanOf
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { reviewingSideOf, type ReviewSide, type ReviewWorkplace, type TaskReview } from "@shared/tasks/reviews";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { beginPlanOf } from "./reviewRoundModel";
import { reviewSnapshot } from "./reviewSnapshot";
import type { TaskService } from "./service";

export type ReviewEdits = ReturnType<typeof createReviewEdits>;

export function createReviewEdits(s: TaskService, clock: Pick<Clock, "iso">) {
  /**
   * いま見ているものの記録（実装後レビューの作業場所は、頼んだチャットの作業場所・記録にある作業場所・実装の作業場所・本体の順に、分かるもの）。
   * 状態を移すトランザクションの外で読む（ファイルと Git を読むので）
   */
  const snapshotFor = (project: Project, t: TaskRow, side: ReviewSide, workplace: ReviewWorkplace | null): Promise<string | null> => {
    const open = s.reviews.openReview(t.id, side);
    const recorded = open?.workplace_kind ? { kind: open.workplace_kind, worktree_path: open.worktree_path } : null;
    const impl = t.impl_workplace_kind ? { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path } : null;
    const wp = workplace ?? recorded ?? impl;
    const workDir = wp?.kind === "worktree" ? wp.worktree_path : project.repo_path;
    return reviewSnapshot({ side, taskDir: s.folderPathOf(project, t.folder), workDir: workDir || null });
  };

  /**
   * その側の回を始める（進行中なら比べずに続け、中断中なら見ていたものを比べて続けるか閉じて新しい回にし、なければ新しい回）。
   * 作業場所は実装後レビューの、頼んだチャットのものだけを記録する（分からなければ前の記録のまま）
   */
  async function begin(project: Project, number: number, side: ReviewSide, workplace: ReviewWorkplace | null): Promise<TaskReview> {
    const t = s.require(project, number);
    const seen = await snapshotFor(project, t, side, workplace);
    const recorded = side === "impl" ? workplace : null;
    const review = tx(
      s.db,
      () => {
        const plan = beginPlanOf(s.reviews.openReview(t.id, side), seen);
        if (plan.kind === "continue" || plan.kind === "resume") return s.reviews.resumeReview(plan.id, { workplace: recorded, snapshot: seen });
        if (plan.kind === "restart") s.reviews.setStatus(plan.closeId, "closed");
        return s.reviews.createReview(t.id, side, { workplace: recorded, snapshot: seen, at: clock.iso() });
      },
      "immediate",
    );
    await s.afterTaskChange(project, t);
    return review;
  }

  /** レビュー中の側（レビュー中でなければ断る。AI のレビューの作業の書き込みは、レビュー中だけ） */
  const sideOf = (t: TaskRow, what: string): ReviewSide => {
    const side = reviewingSideOf(t.state);
    if (side === null) throw new Invalid(`${TASK_STATE_LABELS[t.state]}なので、${what}ません（仕様レビュー中・実装後レビュー中だけです）`);
    return side;
  };

  return {
    begin,
    /**
     * AI のレビューの作業の書き込みの前に、レビュー中の側の回を用意する（進行中ならそれ、回が始まる前なら始める）。チャットで頼まれた AI は、
     * もうレビュー中だと自分では移せず、頼んだ依頼の始まりも通らないので、書き込みで回を始められるようにするため
     */
    async ensure(project: Project, number: number, workplace: ReviewWorkplace | null, what: string): Promise<TaskReview> {
      const t = s.require(project, number);
      const side = sideOf(t, what);
      return s.reviews.startedReview(t.id, side) ?? begin(project, number, side, workplace);
    },
    /** レビュー中の側の、まだ終えていない回を閉じて、新しい回を始める（見ていたものが変わっていなくても、最初から見直すと頼まれたとき） */
    async renew(project: Project, number: number, workplace: ReviewWorkplace | null): Promise<TaskReview> {
      const t = s.require(project, number);
      const side = sideOf(t, "レビューを新しい回にでき");
      const seen = await snapshotFor(project, t, side, workplace);
      const review = tx(
        s.db,
        () => {
          const open = s.reviews.openReview(t.id, side);
          if (open) s.reviews.setStatus(open.id, "closed");
          return s.reviews.createReview(t.id, side, { workplace: side === "impl" ? workplace : null, snapshot: seen, at: clock.iso() });
        },
        "immediate",
      );
      await s.afterTaskChange(project, t);
      return review;
    },
  };
}
