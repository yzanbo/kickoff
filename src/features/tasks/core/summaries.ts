// タスク 1 行（TaskSummary）とタスク候補 1 件（CandidateItem）の組み立て（service.ts から分けた純粋な関数）
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskClosing } from "@shared/tasks/closing";
import { parentPath } from "@shared/foundation/path";
import { candidateItemName, taskNameOf } from "@shared/tasks/names";
import type { FindingCounts } from "@shared/tasks/findings";
import type { TaskLock } from "@shared/tasks/lock";
import { reviewingSideOf, type ReviewSide } from "@shared/tasks/reviews";
import { progressCountsList, progressKindOf } from "@shared/tasks/steps";
import type { CandidateItem, TaskSummary } from "@shared/tasks/types";
import type { TaskWait } from "@shared/tasks/waits";
import type { CandidateRow, StoredCandidateEvent } from "./db/candidates";
import type { StepCount } from "./db/steps";
import type { TaskRow } from "./db/tasks";
import type { ViewpointCount } from "./db/viewpoints";
import { reviewBackOf } from "./reviewRoundModel";
import { showsWaitsEnded } from "./waitModel";

/** 鍵ごとの数（鍵が null のものは数えない） */
export const countBy = <T>(list: readonly T[], key: (x: T) => string | number | null): Map<string | number, number> => {
  const out = new Map<string | number, number>();
  for (const x of list) {
    const k = key(x);
    if (k !== null) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
};

/** 一覧の 1 行に添えるレビューの様子（完了した数・レビュー中の側の回が進行中か・中断して戻る先・進みに数える観点の数） */
export interface ReviewGlance {
  completed: number;
  started: boolean;
  back: TaskState | null;
  viewpoints: ViewpointCount | undefined;
}

/** タスク候補の記録を、候補のパスごとに分ける（記録の順のまま） */
export function eventsByPath(list: readonly StoredCandidateEvent[]): Map<string, StoredCandidateEvent[]> {
  const out = new Map<string, StoredCandidateEvent[]>();
  for (const e of list) {
    const same = out.get(e.path);
    if (same) same.push(e);
    else out.set(e.path, [e]);
  }
  return out;
}

/** レビューの様子を組み立てる（startedSides = 進行中の記録のある側・last = 状態の履歴の最後の行。中断して戻る先はレビュー中だけ読む） */
export function reviewGlanceOf(
  t: Pick<TaskRow, "state">,
  parts: { completed: number; startedSides: readonly ReviewSide[]; last: () => { from: TaskState; to: TaskState } | undefined; viewpoints: ViewpointCount | undefined },
): ReviewGlance {
  const side = reviewingSideOf(t.state);
  return {
    completed: parts.completed,
    started: side !== null && parts.startedSides.includes(side),
    back: side === null ? null : reviewBackOf(parts.last(), t.state),
    viewpoints: parts.viewpoints,
  };
}

/**
 * 一覧の 1 行のタスクを組み立てる（進みの数は、状態で決まる対象（progressKindOf）: いまのリスト（stepCount）か、レビュー中の側のレビューの観点か、
 * 仕様レビュー修正中の修正の記録の対象の指摘。出さない状態は 0。lock = いまのロック・closing = 片付けの知らせ・waits = 完了を待っている相手）
 */
export function summarizeTask(
  t: TaskRow,
  folderFound: boolean,
  stepCount: StepCount | undefined,
  pending: number,
  review: ReviewGlance,
  findings: FindingCounts,
  lock: TaskLock | null,
  closing: TaskClosing | null,
  waits: TaskWait[],
): TaskSummary {
  const kind = progressKindOf(t.state);
  // いまのリストが、その状態で AI が進めている作業のリストと違う種類なら数えない（progressCountsList）
  const listCount = stepCount && progressCountsList(t.state, stepCount.list.kind) ? stepCount : undefined;
  const counts =
    kind === "viewpoints" ? review.viewpoints : kind === "fix_targets" ? { total: findings.fixTotal, checked: findings.fixDone } : kind === "list" ? listCount : undefined;
  return {
    number: t.number,
    name: taskNameOf(t.folder),
    folder: t.folder,
    folder_missing: !folderFound,
    state: t.state,
    state_changed_at: t.state_changed_at,
    cancel_reason: t.cancel_reason,
    steps_total: counts?.total ?? 0,
    steps_checked: counts?.checked ?? 0,
    steps_list: kind === "list" ? (listCount?.list ?? null) : null,
    pending_proposals: pending,
    review_completed_count: review.completed,
    review_started: review.started,
    review_back_state: review.back,
    open_findings_count: findings.open,
    total_findings_count: findings.total,
    fix_selected_total: findings.fixTotal,
    fix_selected_done: findings.fixDone,
    fix_scope_open_count: findings.scopeOpen,
    worker_chat_id: t.worker_chat_id,
    lock,
    closing,
    waits,
    waits_ended: showsWaitsEnded(t, waits),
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
