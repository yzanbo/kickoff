// レビューの観点を変える（足す・書き換える・チェック・消す・☐ を丸ごと書き直す）。誰が変えたか（人・AI）を残す。
// 人はどのレビューの観点もいつでも変えられる。AI に許す範囲（いまのレビューの ☐ だけ）は AI のツールが先に確かめる（reviewRoundModel.ts の aiViewpointBlock）
import type { Project } from "@shared/projects/types";
import type { NewViewpointBody, TaskReview, TaskReviewViewpoint } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { tx } from "@/foundation/core/db/tx";
import { Invalid, NotFound } from "@/foundation/core/errors";
import type { ViewpointInput } from "./db/viewpoints";
import type { TaskRow } from "./db/tasks";
import { partForSide } from "./reviewRoundModel";
import type { TaskService } from "./service";

export function createViewpointEdits(s: TaskService) {
  const textOf = (text: string): string => {
    const t = text.trim();
    if (!t) throw new Invalid("観点の文を書いてください");
    return t;
  };
  const reviewOf = (t: TaskRow, reviewId: number): TaskReview => {
    const review = s.reviews.getReview(t.id, reviewId);
    if (!review) throw new NotFound("レビューが見つかりません");
    return review;
  };
  const viewpointOf = (t: TaskRow, id: number): TaskReviewViewpoint => {
    const v = s.reviews.viewpoints.getViewpoint(t.id, id);
    if (!v) throw new NotFound("観点が見つかりません");
    return v;
  };

  return {
    viewpointOf: (project: Project, number: number, id: number): TaskReviewViewpoint => viewpointOf(s.require(project, number), id),
    /** レビューに足す（部分は実装後レビューだけで、省けばコード。after はそのレビューの観点の後ろ（null で先頭）、省けばいちばん下） */
    async add(project: Project, number: number, reviewId: number, body: NewViewpointBody, actor: Actor): Promise<TaskReviewViewpoint> {
      const t = s.require(project, number);
      const review = reviewOf(t, reviewId);
      if (body.after != null && viewpointOf(t, body.after).review_id !== review.id) throw new Invalid(`観点 ID ${body.after} は、このレビューの観点ではありません`);
      const input = { text: textOf(body.text), part: partForSide(review.side, body.part) };
      const added = tx(s.db, () => {
        const v = s.reviews.viewpoints.addViewpoint(t.id, review.id, input, body.after);
        s.records.events.add(t.id, actor, { kind: "viewpoint", change: "added", text: v.text });
        return v;
      });
      await s.afterTaskChange(project, t);
      return added;
    },
    async setText(project: Project, number: number, id: number, text: string, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const next = textOf(text);
      if (viewpointOf(t, id).text === next) return;
      s.reviews.viewpoints.setViewpointText(id, next);
      s.records.events.add(t.id, actor, { kind: "viewpoint", change: "edited", text: next });
      await s.afterTaskChange(project, t);
    },
    /** チェックを入れる・外す（誰がいつを残す。外すと消える） */
    async check(project: Project, number: number, id: number, checked: boolean, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const v = viewpointOf(t, id);
      if ((v.checked_at !== null) === checked) return;
      s.reviews.viewpoints.checkViewpoint(id, checked ? actor : null);
      s.records.events.add(t.id, actor, { kind: "viewpoint", change: checked ? "checked" : "unchecked", text: v.text });
      await s.afterTaskChange(project, t);
    },
    async remove(project: Project, number: number, id: number, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const v = viewpointOf(t, id);
      s.reviews.viewpoints.removeViewpoint(id);
      s.records.events.add(t.id, actor, { kind: "viewpoint", change: "removed", text: v.text });
      await s.afterTaskChange(project, t);
    },
    /** レビューの ☐ の観点を書き直す（☑ は残す。どこまで見たかの記録を消さないため。部分は側に合わせる） */
    async writeUnchecked(project: Project, number: number, review: TaskReview, items: readonly ViewpointInput[], actor: Actor): Promise<TaskReviewViewpoint[]> {
      const t = s.require(project, number);
      const inputs = items.map((item) => ({ text: textOf(item.text), part: partForSide(review.side, item.part) }));
      const written = tx(s.db, () => {
        const list = s.reviews.viewpoints.replaceUnchecked(t.id, review.id, inputs);
        s.records.events.add(t.id, actor, { kind: "review_steps_written", count: list.length });
        return list;
      });
      await s.afterTaskChange(project, t);
      return written;
    },
  };
}
