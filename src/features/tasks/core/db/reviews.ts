// レビューの回（task_reviews）・指摘（task_review_findings）・経緯（task_review_finding_entries）の店。
// 完了した回の件数と報告は確定した時点の記録として保持し、後の回で指摘の状態が変わっても変わらない
import type { DatabaseSync } from "node:sqlite";
import type { FindingCounts, FindingEntryKind, FindingStatus, ReviewWorkplace, TaskReview, TaskReviewFinding, TaskReviewFindingEntry } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewFindingEntriesTable, taskReviewFindingsTable, taskReviewsTable } from "@/features/tasks/core/tables";
import type { RestoredFinding, RestoredReview } from "./reviewLegacy";

type ReviewRow = ReturnType<ReturnType<typeof taskReviewsTable.on>["list"]>[number];
type FindingRow = ReturnType<ReturnType<typeof taskReviewFindingsTable.on>["list"]>[number];
type EntryRow = ReturnType<ReturnType<typeof taskReviewFindingEntriesTable.on>["list"]>[number];

const toReview = ({ id, review_number, impl_round, status, workplace_kind, worktree_path, finding_count, started_at, completed_at }: ReviewRow): TaskReview => ({
  id,
  review_number,
  impl_round,
  status,
  workplace_kind,
  worktree_path,
  finding_count,
  started_at,
  completed_at,
});

const EMPTY_COUNTS: FindingCounts = { open: 0, total: 0, selectedTotal: 0, selectedDone: 0 };

export function createReviewStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const reviews = taskReviewsTable.on(db);
  const findings = taskReviewFindingsTable.on(db);
  const entries = taskReviewFindingEntriesTable.on(db);

  const selectMaxReviewNum = db.prepare("SELECT COALESCE(MAX(review_number), 0) AS n FROM task_reviews WHERE task_id = ?");
  const selectCompletedOf = db.prepare("SELECT COUNT(*) AS n FROM task_reviews WHERE task_id = ? AND status = 'completed'");
  const selectCompletedIn = db.prepare("SELECT r.task_id, COUNT(*) AS n FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.status = 'completed' GROUP BY r.task_id");
  const selectReportedCount = db.prepare("SELECT COUNT(DISTINCT finding_id) AS n FROM task_review_finding_entries WHERE review_id = ? AND kind IN ('reported', 'reopened')");
  const selectFindingSummaryOf = db.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open, SUM(selected_for_fix) AS selected_total, SUM(CASE WHEN selected_for_fix = 1 AND status <> 'open' THEN 1 ELSE 0 END) AS selected_done FROM task_review_findings WHERE task_id = ?",
  );
  const selectFindingSummariesIn = db.prepare(
    "SELECT f.task_id, COUNT(*) AS total, SUM(CASE WHEN f.status = 'open' THEN 1 ELSE 0 END) AS open, SUM(f.selected_for_fix) AS selected_total, SUM(CASE WHEN f.selected_for_fix = 1 AND f.status <> 'open' THEN 1 ELSE 0 END) AS selected_done FROM task_review_findings f JOIN tasks t ON t.id = f.task_id WHERE t.project_id = ? GROUP BY f.task_id",
  );
  // 付けた数で「新しく付けたか」を見分ける（直しの開始を取り消すときに、そのとき付けた印だけを外すため）
  const markTarget = db.prepare("UPDATE task_review_findings SET selected_for_fix = 1 WHERE task_id = ? AND id = ? AND selected_for_fix = 0");
  const unmarkTarget = db.prepare("UPDATE task_review_findings SET selected_for_fix = 0 WHERE task_id = ? AND id = ?");
  const deleteEntries = db.prepare("DELETE FROM task_review_finding_entries WHERE task_id = ?");
  const deleteFindings = db.prepare("DELETE FROM task_review_findings WHERE task_id = ?");
  const deleteReviews = db.prepare("DELETE FROM task_reviews WHERE task_id = ?");

  const reviewNumberMap = (taskId: number): Map<number, number> => new Map(reviews.list("task_id = ?", [taskId]).map((r) => [r.id, r.review_number]));

  const hydrateEntry = (e: EntryRow, numbers: ReadonlyMap<number, number>): TaskReviewFindingEntry => ({
    id: e.id,
    review_id: e.review_id,
    review_number: e.review_id === null ? null : (numbers.get(e.review_id) ?? null),
    kind: e.kind,
    note: e.note,
    actor: e.actor,
    created_at: e.created_at,
  });

  const hydrateFinding = (f: FindingRow, numbers: ReadonlyMap<number, number>, list: readonly EntryRow[]): TaskReviewFinding => ({
    id: f.id,
    first_review_id: f.first_review_id,
    first_review_number: f.first_review_id === null ? null : (numbers.get(f.first_review_id) ?? null),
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
    entries: list.map((e) => hydrateEntry(e, numbers)),
  });

  const activeRow = (taskId: number): ReviewRow | undefined => reviews.one("task_id = ? AND status = 'in_progress'", [taskId]);

  const toCounts = (r: { total: number; open: number | null; selected_total: number | null; selected_done: number | null } | undefined): FindingCounts =>
    !r || r.total === 0 ? EMPTY_COUNTS : { total: r.total, open: r.open ?? 0, selectedTotal: r.selected_total ?? 0, selectedDone: r.selected_done ?? 0 };

  return {
    listReviews: (taskId: number): TaskReview[] => reviews.list("task_id = ?", [taskId]).map(toReview),
    activeReview: (taskId: number): TaskReview | undefined => {
      const r = activeRow(taskId);
      return r ? toReview(r) : undefined;
    },
    latestCompletedReview(taskId: number): TaskReview | undefined {
      const list = reviews.list("task_id = ? AND status = 'completed'", [taskId]);
      const last = list.at(-1);
      return last ? toReview(last) : undefined;
    },
    completedCountOf: (taskId: number): number => (selectCompletedOf.get(taskId) as { n: number }).n,
    completedCounts(projectId: number): Map<number, number> {
      return new Map((selectCompletedIn.all(projectId) as { task_id: number; n: number }[]).map((r) => [r.task_id, r.n]));
    },
    /** レビューを開始または途中再開する（既に進行中の回があればそれを使い、作業場所だけ最新に更新する） */
    startOrResumeReview(taskId: number, implRound: number, workplace?: ReviewWorkplace | null): TaskReview {
      const existing = activeRow(taskId);
      const wp = workplace ? { workplace_kind: workplace.kind, worktree_path: workplace.kind === "worktree" ? workplace.worktree_path : null } : null;
      if (existing) {
        return toReview(wp ? reviews.update(existing.id, wp) : existing);
      }
      const nextNum = (selectMaxReviewNum.get(taskId) as { n: number }).n + 1;
      const inserted = reviews.insert({
        task_id: taskId,
        review_number: nextNum,
        impl_round: implRound,
        status: "in_progress",
        workplace_kind: wp?.workplace_kind ?? null,
        worktree_path: wp?.worktree_path ?? null,
        finding_count: null,
        started_at: clock.iso(),
        completed_at: null,
      });
      return toReview(inserted);
    },
    /** 進行中のレビューの作業場所を更新する（レビュー中にチャットで続行したとき） */
    recordReviewWorkplace(taskId: number, workplace: ReviewWorkplace): TaskReview | undefined {
      const existing = activeRow(taskId);
      if (!existing) return undefined;
      return toReview(
        reviews.update(existing.id, {
          workplace_kind: workplace.kind,
          worktree_path: workplace.kind === "worktree" ? workplace.worktree_path : null,
        }),
      );
    },
    /** 進行中のレビューを完了として確定する（その回で報告・再指摘された指摘数を固定する。呼び出し側でトランザクションを張る） */
    completeActiveReview(taskId: number, implRound: number, completedAt: string): TaskReview {
      const active = activeRow(taskId) ?? this.startOrResumeReview(taskId, implRound);
      const count = (selectReportedCount.get(active.id) as { n: number }).n;
      return toReview(reviews.update(active.id, { status: "completed", finding_count: count, completed_at: completedAt }));
    },
    listFindings(taskId: number): TaskReviewFinding[] {
      const numbers = reviewNumberMap(taskId);
      const allEntries = entries.list("task_id = ?", [taskId]);
      const byFinding = new Map<number, EntryRow[]>();
      for (const e of allEntries) {
        const list = byFinding.get(e.finding_id);
        if (list) list.push(e);
        else byFinding.set(e.finding_id, [e]);
      }
      return findings.list("task_id = ?", [taskId]).map((f) => hydrateFinding(f, numbers, byFinding.get(f.id) ?? []));
    },
    getFinding(taskId: number, findingId: number): TaskReviewFinding | undefined {
      const f = findings.get(findingId);
      if (!f || f.task_id !== taskId) return undefined;
      return hydrateFinding(f, reviewNumberMap(taskId), entries.list("finding_id = ?", [f.id]));
    },
    findingSummaryOf(taskId: number): FindingCounts {
      return toCounts(selectFindingSummaryOf.get(taskId) as { total: number; open: number | null; selected_total: number | null; selected_done: number | null } | undefined);
    },
    findingSummaries(projectId: number): Map<number, FindingCounts> {
      const rows = selectFindingSummariesIn.all(projectId) as { task_id: number; total: number; open: number | null; selected_total: number | null; selected_done: number | null }[];
      return new Map(rows.map((r) => [r.task_id, toCounts(r)]));
    },
    /** 新しいレビュー指摘を登録する（reviewId は進行中のレビューの ID、手動登録などは null） */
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
        return this.getFinding(taskId, row.id)!;
      });
    },
    /** 指摘の状態を更新し、経緯（修正済み・見送り・再指摘）を残す（clearFixTarget は再レビューでの再指摘時のみ true にする） */
    updateFindingStatus(
      taskId: number,
      findingId: number,
      input: { status: FindingStatus; note: string | null; reviewId: number | null; actor: Actor; clearFixTarget?: boolean },
    ): TaskReviewFinding {
      return tx(db, () => {
        const now = clock.iso();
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
          created_at: now,
        });
        return this.getFinding(taskId, findingId)!;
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
    /** 控えからレビューの回・指摘・経緯を復元する（review_number で回の ID を引き直す） */
    restore(taskId: number, list: readonly RestoredReview[], findingList: readonly RestoredFinding[]): void {
      tx(db, () => {
        deleteEntries.run(taskId);
        deleteFindings.run(taskId);
        deleteReviews.run(taskId);
        const idByNum = new Map<number, number>();
        for (const r of list) {
          const inserted = reviews.insert({
            task_id: taskId,
            review_number: r.review_number,
            impl_round: r.impl_round,
            status: r.status,
            workplace_kind: r.workplace_kind,
            worktree_path: r.workplace_kind === "worktree" ? r.worktree_path : null,
            finding_count: r.finding_count,
            started_at: r.started_at,
            completed_at: r.completed_at,
          });
          idByNum.set(r.review_number, inserted.id);
        }
        for (const f of findingList) {
          const inserted = findings.insert({
            task_id: taskId,
            first_review_id: f.first_review_number === null ? null : (idByNum.get(f.first_review_number) ?? null),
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
          });
          for (const e of f.entries) {
            entries.insert({
              task_id: taskId,
              finding_id: inserted.id,
              review_id: e.review_number === null ? null : (idByNum.get(e.review_number) ?? null),
              kind: e.kind,
              note: e.note,
              actor: e.actor,
              created_at: e.created_at,
            });
          }
        }
      });
    },
  };
}
