// レビュー指摘の行と型の読み替え（答えの列 ↔ FindingAnswer・経緯のレビューの側と番号）。指摘の店（findings.ts）で使う
import type { FindingAnswer, ReviewSide, TaskReviewFinding, TaskReviewFindingEntry } from "@shared/tasks/reviews";
import type { taskReviewFindingEntriesTable, taskReviewFindingsTable } from "@/features/tasks/core/tables";

export type FindingRow = ReturnType<ReturnType<typeof taskReviewFindingsTable.on>["list"]>[number];
export type FindingEntryRow = ReturnType<ReturnType<typeof taskReviewFindingEntriesTable.on>["list"]>[number];
/** レビューの ID から側と番号を引く表 */
export type ReviewRefs = ReadonlyMap<number, { side: ReviewSide; number: number }>;

/** 答えの列（答えがなければ全部 null。表の CHECK と同じ組: 選択肢は番号だけ・「そのほか」は文だけ・「直さない」はどちらもない） */
export const answerColumns = (a: FindingAnswer | null) => ({
  answer_kind: a?.kind ?? null,
  answer_option: a?.kind === "option" ? a.option : null,
  answer_text: a?.kind === "other" ? a.text : null,
  answer_via: a?.via ?? null,
  answered_at: a?.answered_at ?? null,
});

const answerOf = (f: FindingRow): FindingAnswer | null =>
  f.answer_kind === null || f.answer_via === null || f.answered_at === null
    ? null
    : { kind: f.answer_kind, option: f.answer_option, text: f.answer_text, via: f.answer_via, answered_at: f.answered_at };

const refOf = (refs: ReviewRefs, id: number | null) => (id === null ? undefined : refs.get(id));

const hydrateEntry = (e: FindingEntryRow, refs: ReviewRefs): TaskReviewFindingEntry => ({
  id: e.id,
  review_id: e.review_id,
  review_side: refOf(refs, e.review_id)?.side ?? null,
  review_number: refOf(refs, e.review_id)?.number ?? null,
  kind: e.kind,
  note: e.note,
  actor: e.actor,
  created_at: e.created_at,
});

export const hydrateFinding = (f: FindingRow, refs: ReviewRefs, list: readonly FindingEntryRow[]): TaskReviewFinding => ({
  id: f.id,
  first_review_id: f.first_review_id,
  first_review_side: refOf(refs, f.first_review_id)?.side ?? null,
  first_review_number: refOf(refs, f.first_review_id)?.number ?? null,
  title: f.title,
  body: f.body,
  evidence: f.evidence,
  side: f.side,
  part: f.part,
  status: f.status,
  resolution: f.resolution,
  selected_for_fix: f.selected_for_fix,
  needs_human: f.needs_human,
  question: f.question,
  options: f.options,
  skip_reason: f.skip_reason,
  answer: answerOf(f),
  created_by: f.created_by,
  updated_by: f.updated_by,
  created_at: f.created_at,
  updated_at: f.updated_at,
  entries: list.map((e) => hydrateEntry(e, refs)),
});
