// レビュー指摘（task_review_findings）と経緯（task_review_finding_entries）の店。
// 完了した回の件数と報告は確定した時点の記録として保持し、後の回で指摘の状態が変わっても変わらない
import type { DatabaseSync } from "node:sqlite";
import type { FindingCounts, FindingEntryKind, FindingStatus, ReviewSide, TaskReviewFinding, TaskReviewFindingEntry } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewFindingEntriesTable, taskReviewFindingsTable, taskReviewsTable } from "@/features/tasks/core/tables";

type FindingRow = ReturnType<ReturnType<typeof taskReviewFindingsTable.on>["list"]>[number];
type EntryRow = ReturnType<ReturnType<typeof taskReviewFindingEntriesTable.on>["list"]>[number];
/** レビューの ID から側と番号を引く表 */
type ReviewRefs = ReadonlyMap<number, { side: ReviewSide; number: number }>;

const EMPTY_COUNTS: FindingCounts = { open: 0, total: 0, selectedTotal: 0, selectedDone: 0 };
type CountRow = { total: number; open: number | null; selected_total: number | null; selected_done: number | null };
const toCounts = (r: CountRow | undefined): FindingCounts =>
  !r || r.total === 0 ? EMPTY_COUNTS : { total: r.total, open: r.open ?? 0, selectedTotal: r.selected_total ?? 0, selectedDone: r.selected_done ?? 0 };

const refOf = (refs: ReviewRefs, id: number | null) => (id === null ? undefined : refs.get(id));

const hydrateEntry = (e: EntryRow, refs: ReviewRefs): TaskReviewFindingEntry => ({
  id: e.id,
  review_id: e.review_id,
  review_side: refOf(refs, e.review_id)?.side ?? null,
  review_number: refOf(refs, e.review_id)?.number ?? null,
  kind: e.kind,
  note: e.note,
  actor: e.actor,
  created_at: e.created_at,
});

const hydrateFinding = (f: FindingRow, refs: ReviewRefs, list: readonly EntryRow[]): TaskReviewFinding => ({
  id: f.id,
  first_review_id: f.first_review_id,
  first_review_side: refOf(refs, f.first_review_id)?.side ?? null,
  first_review_number: refOf(refs, f.first_review_id)?.number ?? null,
  title: f.title,
  body: f.body,
  evidence: f.evidence,
  status: f.status,
  resolution: f.resolution,
  selected_for_fix: f.selected_for_fix,
  created_by: f.created_by,
  updated_by: f.updated_by,
  created_at: f.created_at,
  updated_at: f.updated_at,
  entries: list.map((e) => hydrateEntry(e, refs)),
});

export function createFindingStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const reviews = taskReviewsTable.on(db);
  const findings = taskReviewFindingsTable.on(db);
  const entries = taskReviewFindingEntriesTable.on(db);
  const SUMMARY =
    "COUNT(*) AS total, SUM(CASE WHEN f.status = 'open' THEN 1 ELSE 0 END) AS open, SUM(f.selected_for_fix) AS selected_total, SUM(CASE WHEN f.selected_for_fix = 1 AND f.status <> 'open' THEN 1 ELSE 0 END) AS selected_done";
  const selectSummaryOf = db.prepare(`SELECT ${SUMMARY} FROM task_review_findings f WHERE f.task_id = ?`);
  const selectSummariesIn = db.prepare(`SELECT f.task_id, ${SUMMARY} FROM task_review_findings f JOIN tasks t ON t.id = f.task_id WHERE t.project_id = ? GROUP BY f.task_id`);
  // 付けた数で「新しく付けたか」を見分ける（直しの開始を取り消すときに、そのとき付けた印だけを外すため）
  const markTarget = db.prepare("UPDATE task_review_findings SET selected_for_fix = 1 WHERE task_id = ? AND id = ? AND selected_for_fix = 0");
  const unmarkTarget = db.prepare("UPDATE task_review_findings SET selected_for_fix = 0 WHERE task_id = ? AND id = ?");

  const refsOf = (taskId: number): ReviewRefs => new Map(reviews.list("task_id = ?", [taskId]).map((r) => [r.id, { side: r.side, number: r.review_number }]));

  const getFinding = (taskId: number, findingId: number): TaskReviewFinding | undefined => {
    const f = findings.get(findingId);
    if (!f || f.task_id !== taskId) return undefined;
    return hydrateFinding(f, refsOf(taskId), entries.list("finding_id = ?", [f.id]));
  };

  return {
    listFindings(taskId: number): TaskReviewFinding[] {
      const refs = refsOf(taskId);
      const byFinding = new Map<number, EntryRow[]>();
      for (const e of entries.list("task_id = ?", [taskId])) byFinding.set(e.finding_id, [...(byFinding.get(e.finding_id) ?? []), e]);
      return findings.list("task_id = ?", [taskId]).map((f) => hydrateFinding(f, refs, byFinding.get(f.id) ?? []));
    },
    getFinding,
    findingSummaryOf: (taskId: number): FindingCounts => toCounts(selectSummaryOf.get(taskId) as CountRow | undefined),
    findingSummaries(projectId: number): Map<number, FindingCounts> {
      const rows = selectSummariesIn.all(projectId) as ({ task_id: number } & CountRow)[];
      return new Map(rows.map((r) => [r.task_id, toCounts(r)]));
    },
    /** 新しいレビュー指摘を登録する（reviewId は進行中のレビューの ID。回が始まる前やレビューの外で足したものは null） */
    addFinding(taskId: number, input: { reviewId: number | null; title: string; body: string; evidence: string | null; actor: Actor }): TaskReviewFinding {
      return tx(db, () => {
        const now = clock.iso();
        const row = findings.insert({
          task_id: taskId,
          first_review_id: input.reviewId,
          title: input.title,
          body: input.body,
          evidence: input.evidence,
          status: "open",
          resolution: null,
          selected_for_fix: false,
          created_by: input.actor,
          updated_by: input.actor,
          created_at: now,
          updated_at: now,
        });
        entries.insert({ task_id: taskId, finding_id: row.id, review_id: input.reviewId, kind: "reported", note: null, actor: input.actor, created_at: now });
        return getFinding(taskId, row.id)!;
      });
    },
    /** 指摘の状態を更新し、経緯（修正済み・見送り・再指摘）を残す（clearFixTarget は再レビューでの再指摘時のみ true にする） */
    updateFindingStatus(
      taskId: number,
      findingId: number,
      input: { status: FindingStatus; note: string | null; reviewId: number | null; actor: Actor; clearFixTarget?: boolean },
    ): TaskReviewFinding {
      return tx(db, () => {
        const entryKind: FindingEntryKind = input.status === "open" ? "reopened" : input.status;
        findings.update(findingId, {
          status: input.status,
          resolution: input.status === "open" ? null : input.note,
          ...(input.clearFixTarget ? { selected_for_fix: false } : {}),
          updated_by: input.actor,
        });
        entries.insert({
          task_id: taskId,
          finding_id: findingId,
          review_id: entryKind === "reopened" ? input.reviewId : null,
          kind: entryKind,
          note: input.note,
          actor: input.actor,
          created_at: clock.iso(),
        });
        return getFinding(taskId, findingId)!;
      });
    },
    /**
     * 指摘に修正対象の印を付ける（ほかの指摘の印は外さない。印は直し終えるか人や AI が外すまで残し、状態を移しても消さないため）。
     * 新しく付けた指摘の ID を返す（もう付いていたものは入らない）
     */
    markFixTargets(taskId: number, findingIds: readonly number[]): number[] {
      return tx(db, () => findingIds.filter((id) => markTarget.run(taskId, id).changes > 0));
    },
    /** 修正対象の印を外す（直しの開始を取り消したときに、そのとき新しく付けた印だけを戻す） */
    unmarkFixTargets(taskId: number, findingIds: readonly number[]): void {
      tx(db, () => {
        for (const id of findingIds) unmarkTarget.run(taskId, id);
      });
    },
  };
}
