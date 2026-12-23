/** 途中で止まることのある Git の操作（衝突したときに、取りやめる・続けるを選んでもらう） */
export type GitOperation = "merge" | "rebase" | "cherry-pick" | "revert";
export const GIT_OPERATION_LABELS: Record<GitOperation, string> = {
  merge: "マージ",
  rebase: "リベース",
  "cherry-pick": "チェリーピック",
  revert: "リバート",
};
