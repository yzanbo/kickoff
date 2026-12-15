// タスク 1 行（TaskSummary）とタスク候補 1 件（CandidateItem）の組み立て（service.ts から分けた純粋な関数）
import { parentPath } from "@shared/foundation/path";
import { candidateItemName, taskNameOf } from "@shared/tasks/names";
import type { FindingCounts } from "@shared/tasks/reviews";
import { progressKindOf } from "@shared/tasks/steps";
import type { CandidateItem, TaskSummary } from "@shared/tasks/types";
import type { CandidateRow, StoredCandidateEvent } from "./db/candidates";
import type { RoundCounts, TaskRow } from "./db/tasks";

export const EMPTY_FINDING_COUNTS: FindingCounts = { open: 0, total: 0, selectedTotal: 0, selectedDone: 0 };

/** 一覧の 1 行のタスクを組み立てる（進みの数は、いまの回の状態で決まる対象） */
export function summarizeTask(
  t: TaskRow,
  folderFound: boolean,
  counts: RoundCounts | undefined,
  pending: number,
  fixes: number,
  reviewCompleted: number,
  findings: FindingCounts,
): TaskSummary {
  const stepCounts = counts?.[progressKindOf(t.state)];
  const fixing = t.state === ("review_fixing" as string);
  return {
    number: t.number,
    name: taskNameOf(t.folder),
    folder: t.folder,
    folder_missing: !folderFound,
    state: t.state,
    state_changed_at: t.state_changed_at,
    cancel_reason: t.cancel_reason,
    steps_confirmed_at: t.steps_confirmed_at,
    round: t.round,
    steps_total: fixing ? findings.selectedTotal : (stepCounts?.total ?? 0),
    steps_checked: fixing ? findings.selectedDone : (stepCounts?.checked ?? 0),
    pending_proposals: pending,
    fix_count: fixes,
    needs_re_review: t.needs_re_review,
    review_completed_count: reviewCompleted,
    open_findings_count: findings.open,
    total_findings_count: findings.total,
    fix_selected_total: findings.selectedTotal,
    fix_selected_done: findings.selectedDone,
  };
}

/** タスク候補 1 件の組み立て */
export function candidateItemOf(rel: string, row: CandidateRow | undefined, pending: number, events: readonly StoredCandidateEvent[]): CandidateItem {
  return {
    path: rel,
    name: candidateItemName(rel),
    heading: parentPath(rel),
    state: row?.state ?? "open",
    state_changed_at: row && row.state !== "open" ? row.state_changed_at : null,
    cancel_reason: row?.cancel_reason ?? null,
    pending_proposals: pending,
    added_by: events.find((e) => e.detail.kind === "added")?.actor ?? null,
    events: events.map(({ path: _path, ...e }) => e),
  };
}
