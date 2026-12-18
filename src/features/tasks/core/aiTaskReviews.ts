// タスクの AI ツール（edit_task・check_step）のうち、レビューの観点と回（aiTaskWrites.ts から呼ぶ）。どれもレビューの作業の書き込みなので、
// 回が始まる前なら回を始めてから書く（reviewEdits.ts の ensure）。AI が変えられるのは、いまの回の ☐ の観点だけ（☑ は aiViewpointBlock で断る）。
// 承認を聞く前に確かめ（聞いたあとで断らないように）、回を始めるのは承認のあと
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { stepProgress } from "@shared/tasks/flow";
import {
  REVIEW_SIDE_LABELS,
  reviewCheckingStateOf,
  reviewingSideOf,
  reviewTitle,
  viewpointsOf,
  type ReviewPart,
  type ReviewSide,
  type ReviewWorkplace,
  type TaskReview,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";
import { aiViewpointBlock } from "./reviewRoundModel";

export interface ViewpointToolInput {
  kind: "write_viewpoints" | "add_viewpoint" | "edit_viewpoint" | "remove_viewpoint" | "new_review";
  text?: string;
  part?: ReviewPart;
  after?: number | null;
  viewpoint_id?: number;
  viewpoints?: { text: string; part?: ReviewPart }[];
}

/** 回に記録する作業場所（呼んだチャットが同じプロジェクトのときだけ。ほかのプロジェクトのチャットの作業場所は、そのタスクのものではないため） */
export const chatReviewWorkplace = (self: Chat, project: Project): ReviewWorkplace | null => (self.project_id === project.id ? workplaceOfChat(self) : null);

/** レビュー中の側（レビュー中でなければ断る） */
function reviewingSide(row: TaskRow, what: string): ReviewSide {
  const side = reviewingSideOf(row.state);
  if (side === null) throw new Error(`${TASK_STATE_LABELS[row.state]}なので、${what}ません（仕様レビュー中・実装後レビュー中だけです）`);
  return side;
}

/** 回を用意した結果の一言（始めた・中断していた回を続けた・見ていたものが変わったので新しい回にした。もう進行中なら空） */
export function beganText(before: TaskReview | undefined, open: TaskReview | undefined, review: TaskReview): string {
  const title = reviewTitle(review.side, review.review_number);
  if (before) return "";
  if (open && open.id === review.id) return `（中断していた${title}を続けます）`;
  if (open) return `（見ていたものが変わったので、${reviewTitle(open.side, open.review_number)}を閉じて${title}を始めました）`;
  return `（${title}を始めました）`;
}

export function createReviewTools(d: TaskToolDeps) {
  /** その側のまだ終えていない回（進行中か中断中） */
  const openOf = (row: TaskRow, side: ReviewSide): TaskReview | undefined => d.service.reviews.openReview(row.id, side);
  /** 変えようとする観点（その側のまだ終えていない回のものだけ。前の回の観点は、もう見終えた記録なので変えない） */
  const viewpointOf = (row: TaskRow, label: string, side: ReviewSide, id: number): TaskReviewViewpoint => {
    const v = d.service.reviews.viewpoints.getViewpoint(row.id, id);
    if (!v) throw new Error(`${label}に観点 ID ${id} はありません（read_task で ID を確かめてください）`);
    const open = openOf(row, side);
    if (v.review_id !== open?.id) throw new Error(`観点 ID ${id} は、いまの${REVIEW_SIDE_LABELS[side]}の回の観点ではないので、AI は変えられません`);
    return v;
  };
  /** 承認のあとに回を用意し、確かめた観点がその回のものかを確かめ直す（中断中の回が、見ていたものが変わって閉じたときは断る） */
  const prepare = async (project: Project, row: TaskRow, self: Chat, side: ReviewSide, what: string, viewpoint?: TaskReviewViewpoint) => {
    const before = d.service.reviews.startedReview(row.id, side);
    const open = openOf(row, side);
    const review = await d.edits.reviews.ensure(project, row.number, chatReviewWorkplace(self, project), what);
    const began = beganText(before, open, review);
    if (viewpoint && viewpoint.review_id !== review.id) throw new Error(`観点 ID ${viewpoint.id} の回は閉じました${began}。read_task で観点を確かめて、書き直してください`);
    return { review, began, title: reviewTitle(review.side, review.review_number) };
  };

  return {
    /** edit_task の観点と回（write_viewpoints・add_viewpoint・edit_viewpoint・remove_viewpoint・new_review） */
    async edit(project: Project, row: TaskRow, label: string, self: Chat, input: ViewpointToolInput, approve: (what: string) => Promise<void>): Promise<string> {
      switch (input.kind) {
        case "write_viewpoints": {
          const side = reviewingSide(row, "観点を書け");
          const items = (input.viewpoints ?? []).map((v) => ({ text: v.text.trim(), part: v.part ?? null })).filter((v) => v.text);
          if (items.length === 0) throw new Error("kind: write_viewpoints には viewpoints（見る観点を 1 つ以上）が要ります");
          await approve(`レビューの観点（チェックのないもの）を ${items.length} 個で書き直す`);
          const { review, began, title } = await prepare(project, row, self, side, "観点を書け");
          const list = await d.edits.viewpoints.writeUnchecked(project, row.number, review, items, "ai");
          const kept = list.filter((v) => v.checked_at !== null).length;
          const written = list.filter((v) => v.checked_at === null);
          return `${label}の${title}の観点を書き直しました${began}（観点 ID ${written.map((v) => v.id).join("・")}${kept > 0 ? `。チェック済みの ${kept} 個はそのまま` : ""}）。1 つ見たら check_step の viewpoint_id でチェックを入れてください。`;
        }
        case "add_viewpoint": {
          const side = reviewingSide(row, "観点を足せ");
          const text = need(input.text, "text", input.kind);
          const after = input.after != null ? viewpointOf(row, label, side, input.after) : undefined;
          await approve(`レビューの観点「${text}」を足す`);
          const { review, began, title } = await prepare(project, row, self, side, "観点を足せ", after);
          const v = await d.edits.viewpoints.add(project, row.number, review.id, { text, part: input.part, after: input.after }, "ai");
          return `${label}の${title}に観点「${v.text}」（観点 ID ${v.id}）を足しました${began}。`;
        }
        case "edit_viewpoint":
        case "remove_viewpoint": {
          const editing = input.kind === "edit_viewpoint";
          const side = reviewingSide(row, editing ? "観点を直せ" : "観点を消せ");
          const v = viewpointOf(row, label, side, need(input.viewpoint_id, "viewpoint_id", input.kind));
          const blocked = aiViewpointBlock(v);
          if (blocked !== null) throw new Error(blocked);
          if (editing) {
            const text = need(input.text, "text", input.kind);
            await approve(`観点 ID ${v.id} を「${text}」に直す`);
            const { began } = await prepare(project, row, self, side, "観点を直せ", v);
            await d.edits.viewpoints.setText(project, row.number, v.id, text, "ai");
            return `${label}の観点 ID ${v.id} を「${text.trim()}」に直しました${began}。`;
          }
          await approve(`観点 ID ${v.id}「${v.text}」を消す`);
          const { began } = await prepare(project, row, self, side, "観点を消せ", v);
          await d.edits.viewpoints.remove(project, row.number, v.id, "ai");
          return `${label}の観点 ID ${v.id}「${v.text}」を消しました${began}。`;
        }
        case "new_review": {
          const side = reviewingSide(row, "レビューを新しい回にでき");
          const open = openOf(row, side);
          await approve(`${REVIEW_SIDE_LABELS[side]}を新しい回にする`);
          const review = await d.edits.reviews.renew(project, row.number, chatReviewWorkplace(self, project));
          const closed = open ? `${reviewTitle(open.side, open.review_number)}を閉じて、` : "";
          return `${label}の${closed}${reviewTitle(review.side, review.review_number)}を始めました。edit_task の write_viewpoints で観点を書いてください。`;
        }
      }
    },

    /** check_step の viewpoint_id（いまの回の観点のチェックを入れる・外す。☑ を外すのは断る。全部見たら確認へ移すよう案内する） */
    async check(project: Project, row: TaskRow, label: string, self: Chat, id: number, checked: boolean, approve: (what: string) => Promise<void>): Promise<string> {
      const side = reviewingSide(row, "観点をチェックでき");
      const v = viewpointOf(row, label, side, id);
      if ((v.checked_at !== null) === checked) return `観点 ID ${v.id} は、もうチェックが${checked ? "入っています" : "外れています"}。`;
      const blocked = checked ? null : aiViewpointBlock(v);
      if (blocked !== null) throw new Error(blocked);
      await approve(`観点 ID ${v.id} のチェックを${checked ? "入れる" : "外す"}`);
      const { review, began, title } = await prepare(project, row, self, side, "観点をチェックでき", v);
      await d.edits.viewpoints.check(project, row.number, v.id, checked, "ai");
      const list = viewpointsOf(d.service.reviews.viewpoints.listViewpoints(row.id), review.id);
      const done = list.filter((x) => x.checked_at !== null).length;
      const next = reviewCheckingStateOf(side);
      const hint =
        checked && done === list.length
          ? `観点を全部見ました。見つけた指摘を edit_task（add_finding / update_finding）やレビューのファイルに書き終えたら、edit_task の state で${TASK_STATE_LABELS[next]}（${next}）にしてください（聞かずに移せます）。`
          : "";
      return `${label}の${title}の観点 ID ${v.id}「${v.text}」のチェックを${checked ? "入れました" : "外しました"}${began}（${stepProgress(done, list.length)}）。${hint}`;
    },
  };
}
