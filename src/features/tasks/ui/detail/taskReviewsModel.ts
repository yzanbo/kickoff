// 直すボタンのポップオーバーに出すもの: 先頭の説明と、直す指摘の一覧。レビューの欄の計算は sections/reviewSectionModel.ts
import type { TaskState } from "@shared/chat/chatTask";
import { findingHomeOf } from "@shared/tasks/findingHome";
import { isUnanswered } from "@shared/tasks/findings";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { REVIEW_PART_LABELS, reviewTitle, type TaskReviewFinding } from "@shared/tasks/reviews";

/** 直すボタンのポップオーバーに並べる、直す指摘の 1 行 */
export interface FixListItem {
  id: number;
  title: string;
  /** 「実装後レビュー 1 回目・コード」「手動登録」（最後に出た回と部分。まだ答えていない人の判断が要るものは「・まだ答えていない」） */
  where: string;
}

/**
 * 直すボタンのポップオーバーに並べる、直す指摘（ids。並びは指摘の並び）。どの回で出たかを添える（古い回で付けた ☑ も、頼む前に見えるように）。
 * 回は、レビューの欄でその指摘を数えている回（findingHomeOf）
 */
export function fixListOf(state: TaskState, findings: readonly TaskReviewFinding[], ids: readonly number[]): FixListItem[] {
  return findings.flatMap((f) => {
    if (!ids.includes(f.id)) return [];
    const { side, reviewId } = findingHomeOf(f, state);
    const number = reviewId === null ? null : (f.entries.find((e) => e.review_id === reviewId)?.review_number ?? null);
    const round = number === null ? "手動登録" : reviewTitle(side, number);
    const where = [round, f.part === null ? null : REVIEW_PART_LABELS[f.part], isUnanswered(f) ? "まだ答えていない" : null].filter((part) => part !== null);
    return [{ id: f.id, title: f.title, where: where.join("・") }];
  });
}

/** 直すボタンのポップオーバーの先頭の説明（直すのは ☑ の付いた指摘だけ。仕様側は仕様書と設計書だけを直し、実装後レビューの直しはステップを書いてから直す） */
export const fixButtonNoteOf = (kind: TaskPromptKind, count: number): string =>
  kind === "spec_fix"
    ? `☑ の付いた仕様側の ${count} 件の指摘だけを、仕様書（設計書があれば、食い違う所も）を直して修正します（コードは変えません）。`
    : `☑ の付いた ${count} 件の指摘から修正ステップを書いて、修正します。`;
