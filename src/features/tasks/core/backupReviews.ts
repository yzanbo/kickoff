// 控え（.kickoff-task.json）のうち、レビューの記録・観点・指摘の形（読むときの決まりと、DB の中身から書く形）。backup.ts から分けた
import { z } from "zod";
import {
  FINDING_ANSWER_KINDS,
  FINDING_ANSWER_VIAS,
  FINDING_ENTRY_KINDS,
  FINDING_STATUSES,
  REVIEW_PARTS,
  REVIEW_SIDES,
  REVIEW_STATUSES,
  REVIEW_WORKPLACE_KINDS,
  viewpointsOf,
  type FindingAnswer,
  type ReviewSide,
  type TaskReview,
  type TaskReviewFinding,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";
import { ACTORS } from "@shared/tasks/types";
import type { RestoredFinding } from "./db/reviewLegacy";
import { partForSide } from "./reviewRoundModel";

const actor = z.enum(ACTORS);
const time = z.string().max(40);

/** 作業場所の種類とパスの組が DB の制約（ワークツリーのときだけパスがある）に合うか */
export const pairMatches = (kind: string | null, worktreePath: string | null): boolean => (kind === "worktree") === (worktreePath !== null);

/** 観点（チェックした人のないチェックは、DB の制約に合わないので、まだ見ていないものとして読む） */
const viewpointBackupSchema = z
  .object({ part: z.enum(REVIEW_PARTS).nullable().default(null), text: z.string().min(1), checked_at: time.nullable().default(null), checked_by: actor.nullable().default(null) })
  .transform((v) => (v.checked_by === null ? { ...v, checked_at: null } : v));

export const reviewBackupSchema = z
  .object({
    // 側を持つ前の控えにはない（どれも実装後レビューで、実装の回 impl_round を持つ。観点はステップの review の行）
    side: z.enum(REVIEW_SIDES).optional(),
    review_number: z.number().int().positive(),
    impl_round: z.number().int().positive().default(1),
    status: z.enum(REVIEW_STATUSES),
    workplace_kind: z.enum(REVIEW_WORKPLACE_KINDS).nullable().default(null),
    worktree_path: z.string().min(1).nullable().default(null),
    finding_count: z.number().int().nonnegative().nullable().default(null),
    started_at: time,
    completed_at: time.nullable().default(null),
    viewpoints: z.array(viewpointBackupSchema).default([]),
  })
  // 種類とパスの組が DB の task_reviews の制約に合わないものは、その回の作業場所だけを未記録として読む（回・指摘はほかと同じく戻す）
  .transform((r) => (pairMatches(r.workplace_kind, r.worktree_path) ? r : { ...r, workplace_kind: null, worktree_path: null }));

/** レビューを側と番号で指す（側を持つ前の控えは、番号があれば実装後レビュー） */
const sideOf = (side: ReviewSide | undefined, n: number | null): ReviewSide | null => (n === null ? null : (side ?? "impl"));

const findingEntryBackupSchema = z.object({
  review_side: z.enum(REVIEW_SIDES).optional(),
  review_number: z.number().int().positive().nullable().default(null),
  kind: z.enum(FINDING_ENTRY_KINDS),
  note: z.string().nullable().default(null),
  actor,
  created_at: time,
});

const answerBackupSchema = z.object({
  kind: z.enum(FINDING_ANSWER_KINDS),
  option: z.number().int().nonnegative().nullable().default(null),
  text: z.string().min(1).nullable().default(null),
  via: z.enum(FINDING_ANSWER_VIAS),
  answered_at: time,
});

export const findingBackupSchema = z.object({
  first_review_side: z.enum(REVIEW_SIDES).optional(),
  first_review_number: z.number().int().positive().nullable().default(null),
  title: z.string().min(1),
  body: z.string().default(""),
  evidence: z.string().nullable().default(null),
  // 側・部分・チップ・問い・答えを持つ前の控えにはない（DB の移行と同じく、側はレビューの側か実装側・部分はコード・チップは AI に任せてよい）
  side: z.enum(REVIEW_SIDES).optional(),
  part: z.enum(REVIEW_PARTS).nullable().optional(),
  status: z.enum(FINDING_STATUSES),
  resolution: z.string().nullable().default(null),
  selected_for_fix: z.boolean().default(false),
  needs_human: z.boolean().default(false),
  question: z.string().min(1).nullable().default(null),
  options: z
    .array(z.object({ text: z.string().min(1), recommended: z.boolean().default(false) }))
    .nullable()
    .default(null),
  skip_reason: z.string().min(1).nullable().default(null),
  answer: answerBackupSchema.nullable().default(null),
  created_by: actor,
  updated_by: actor,
  created_at: time,
  updated_at: time,
  entries: z.array(findingEntryBackupSchema).default([]),
});

/** 答えの組が DB の制約（選択肢は番号だけ・「そのほか」は文だけ・「直さない」はどちらもない）に合わなければ、答えていないものとして読む */
function answerOf(a: z.infer<typeof answerBackupSchema> | null): FindingAnswer | null {
  if (a === null) return null;
  const option = a.kind === "option" ? a.option : null;
  const text = a.kind === "other" ? a.text : null;
  if ((a.kind === "option" && option === null) || (a.kind === "other" && text === null)) return null;
  return { ...a, option, text };
}

/** 控えの指摘を戻す形にする（側のない控えは移行と同じ決まりで側と部分を決める。☑ は未対応のものだけ戻す: 表の CHECK に合わせる） */
export function restoredFindingOf({ first_review_side, side, part, entries, answer, ...f }: z.infer<typeof findingBackupSchema>): RestoredFinding {
  const reviewSide = sideOf(first_review_side, f.first_review_number);
  const own = side ?? reviewSide ?? "impl";
  return {
    ...f,
    first_review_side: reviewSide,
    side: own,
    part: partForSide(own, part),
    selected_for_fix: f.selected_for_fix && f.status === "open",
    answer: answerOf(answer),
    entries: entries.map(({ review_side, ...e }) => ({ ...e, review_side: sideOf(review_side, e.review_number) })),
  };
}

/** 控えに書くレビューの記録（観点は記録ごと。ID は書かない） */
export const reviewsBackupOf = (reviews: readonly TaskReview[], viewpoints: readonly TaskReviewViewpoint[]) =>
  reviews.map(({ id, side, review_number, status, workplace_kind, worktree_path, finding_count, started_at, completed_at }) => ({
    side,
    review_number,
    status,
    workplace_kind,
    worktree_path,
    finding_count,
    started_at,
    completed_at,
    viewpoints: viewpointsOf(viewpoints, id).map(({ part, text, checked_at, checked_by }) => ({ part, text, checked_at, checked_by })),
  }));

/** 控えに書く指摘（ID は書かず、レビューは側と番号で指す） */
export const findingsBackupOf = (findings: readonly TaskReviewFinding[]): RestoredFinding[] =>
  findings.map(({ id: _id, first_review_id: _review, entries, ...f }) => ({
    ...f,
    entries: entries.map(({ review_side, review_number, kind, note, actor: by, created_at: at }) => ({ review_side, review_number, kind, note, actor: by, created_at: at })),
  }));
