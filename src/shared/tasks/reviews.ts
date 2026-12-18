// レビューの回・指摘・経緯の型と純粋な計算。コア・画面・AI の文で同じ形を使う
import type { Actor } from "@shared/foundation/actors";

/** レビューの回の状態（in_progress = レビュー中・completed = 実装後レビュー確認へ進んだ完了済み） */
export const REVIEW_STATUSES = ["in_progress", "completed"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** レビュー対象になった作業場所の種類（main = プロジェクト本体・worktree = ワークツリー） */
export const REVIEW_WORKPLACE_KINDS = ["main", "worktree"] as const;
export type ReviewWorkplaceKind = (typeof REVIEW_WORKPLACE_KINDS)[number];

/** レビュー対象になった作業場所（画面・API で渡す形） */
export interface ReviewWorkplace {
  kind: ReviewWorkplaceKind;
  worktree_path: string | null;
}

/** レビュー指摘の状態（未対応・修正済み・見送り） */
export const FINDING_STATUSES = ["open", "fixed", "wont_fix"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  open: "未対応",
  fixed: "修正済み",
  wont_fix: "見送り",
};

/** 指摘の経緯の種類（reported = 初回報告・fixed = 修正済み・wont_fix = 見送り・reopened = 再レビューで再指摘） */
export const FINDING_ENTRY_KINDS = ["reported", "fixed", "wont_fix", "reopened"] as const;
export type FindingEntryKind = (typeof FINDING_ENTRY_KINDS)[number];
export const FINDING_ENTRY_KIND_LABELS: Record<FindingEntryKind, string> = {
  reported: "報告",
  fixed: "修正済み",
  wont_fix: "見送り",
  reopened: "再指摘",
};

/** レビューの回（タスク全体で 1 から連番。実装の回が変わっても累計と過去の履歴を引き継ぐ） */
export interface TaskReview {
  id: number;
  /** タスク全体で何回目のレビューか（1 から） */
  review_number: number;
  /** どの実装の回に対するレビューか */
  impl_round: number;
  status: ReviewStatus;
  /** レビュー対象になった作業場所の種類（null = 旧タスクなど作業場所が記録されていない） */
  workplace_kind: ReviewWorkplaceKind | null;
  /** workplace_kind === "worktree" のときのワークツリーのパス（ほかは null） */
  worktree_path: string | null;
  /** 完了時に確定した、その回で報告した指摘数（進行中や旧記録からの移行で不明なら null） */
  finding_count: number | null;
  started_at: string;
  completed_at: string | null;
}

/** 指摘の経緯・各回での報告の 1 件 */
export interface TaskReviewFindingEntry {
  id: number;
  /** 報告・再指摘されたレビューの回の ID（修正・見送り・回に紐づかない手動登録は null） */
  review_id: number | null;
  /** review_id に対応するレビュー回番号（なければ null） */
  review_number: number | null;
  kind: FindingEntryKind;
  /** 修正内容・見送り理由・再指摘の理由など（なければ null） */
  note: string | null;
  actor: Actor;
  created_at: string;
}

/** レビュー指摘 1 件 */
export interface TaskReviewFinding {
  id: number;
  /** 最初に報告されたレビューの回の ID（手動登録などで回に紐づかない場合は null） */
  first_review_id: number | null;
  /** 最初に報告されたレビューの回番号（なければ null） */
  first_review_number: number | null;
  title: string;
  body: string;
  /** ファイル・行などの根拠（なければ null） */
  evidence: string | null;
  status: FindingStatus;
  /** 最新の修正内容または見送り理由（未対応なら null） */
  resolution: string | null;
  /** 今回のレビュー指摘修正の対象として選ばれているか */
  selected_for_fix: boolean;
  created_by: Actor;
  updated_by: Actor;
  created_at: string;
  updated_at: string;
  /** 報告・修正・見送り・再指摘の経緯（古い順） */
  entries: TaskReviewFindingEntry[];
}

/** 指摘の件数の要約（一覧・詳細・進みで共通に使う） */
export interface FindingCounts {
  open: number;
  total: number;
  selectedTotal: number;
  selectedDone: number;
}

/** 指摘の一覧から件数の要約を求める */
export function findingCountsOf(findings: readonly Pick<TaskReviewFinding, "status" | "selected_for_fix">[]): FindingCounts {
  let open = 0;
  let selectedTotal = 0;
  let selectedDone = 0;
  for (const f of findings) {
    if (f.status === "open") open++;
    if (f.selected_for_fix) {
      selectedTotal++;
      if (f.status !== "open") selectedDone++;
    }
  }
  return { open, total: findings.length, selectedTotal, selectedDone };
}

/** 完了したレビューの累計 */
export function completedReviewCountOf(reviews: readonly Pick<TaskReview, "status">[]): number {
  return reviews.filter((r) => r.status === "completed").length;
}

/** 指定したレビューの回で報告または再指摘された指摘（ID の順。同じ指摘が複数回記録されていても 1 件にまとめる） */
export function findingsInReview(findings: readonly TaskReviewFinding[], reviewNumber: number): TaskReviewFinding[] {
  return findings.filter((f) =>
    f.entries.some((e) => e.review_number === reviewNumber && (e.kind === "reported" || e.kind === "reopened")),
  );
}

/** どのレビューの回にも紐づかない指摘（旧タスクへの手動登録など） */
export function standaloneFindings(findings: readonly TaskReviewFinding[]): TaskReviewFinding[] {
  return findings.filter((f) => !f.entries.some((e) => e.review_number !== null && (e.kind === "reported" || e.kind === "reopened")));
}

/** レビュー指摘を新しく登録する本文 */
export interface NewFindingBody {
  title: string;
  body?: string;
  evidence?: string | null;
}

/** レビュー指摘の状態を変える本文（見送りには理由 note が要る） */
export interface FindingPatch {
  status: FindingStatus;
  note?: string | null;
}
