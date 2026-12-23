// 修正の記録（task_fix_records）と対象の指摘（task_fix_record_findings）の店と、指摘の件数の要約。
// どの記録がいまの記録か・件数の数え方は @shared/tasks/findings（currentFixRecordOf・findingCountsOf）で、ここは DB から集めて渡すだけ
import type { DatabaseSync } from "node:sqlite";
import { taskPhaseOf, type TaskState } from "@shared/chat/chatTask";
import { currentFixRecordOf, findingCountsOf, sideOfPhase, type FindingCounts, type FixRecordFacts } from "@shared/tasks/findings";
import type { FindingStatus, ReviewSide } from "@shared/tasks/reviews";
import { taskFixRecordsTable } from "@/features/tasks/core/tables";

type FactRow = { task_id: number; id: number; side: ReviewSide; status: FindingStatus; selected_for_fix: number };
type RecordRow = { id: number; task_id: number; side: ReviewSide; created_at: string };

const factOf = (r: FactRow) => ({ id: r.id, side: r.side, status: r.status, selected_for_fix: r.selected_for_fix === 1 });

/** 要約に使う記録の側（仕様と設計の大グループのあいだは仕様側、ほかは実装側。直す範囲と同じ決め方） */
const countSideOf = (state: TaskState): ReviewSide => sideOfPhase(taskPhaseOf(state));

export function createFixRecordStore(db: DatabaseSync) {
  const records = taskFixRecordsTable.on(db);
  const insertTarget = db.prepare("INSERT OR IGNORE INTO task_fix_record_findings (record_id, finding_id) VALUES (?, ?)");
  const deleteTarget = db.prepare("DELETE FROM task_fix_record_findings WHERE record_id = ? AND finding_id = ?");
  const selectTargetsOf = db.prepare("SELECT finding_id FROM task_fix_record_findings WHERE record_id = ?");
  const selectFactsOf = db.prepare("SELECT task_id, id, side, status, selected_for_fix FROM task_review_findings WHERE task_id = ? ORDER BY id");
  const selectCompletedOf = db.prepare("SELECT completed_at FROM task_reviews WHERE task_id = ? AND side = ? AND status = 'completed' ORDER BY id DESC LIMIT 1");
  // 一覧の分は、タスクごとに引き直さず 4 回で読む
  const selectFactsIn = db.prepare(
    "SELECT f.task_id, f.id, f.side, f.status, f.selected_for_fix FROM task_review_findings f JOIN tasks t ON t.id = f.task_id WHERE t.project_id = ? ORDER BY f.id",
  );
  const selectRecordsIn = db.prepare("SELECT r.id, r.task_id, r.side, r.created_at FROM task_fix_records r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? ORDER BY r.id");
  const selectCompletedIn = db.prepare(
    "SELECT r.task_id, r.side, r.completed_at FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.status = 'completed' ORDER BY r.id",
  );
  const selectTargetsIn = db.prepare(
    "SELECT rf.record_id, rf.finding_id FROM task_fix_record_findings rf JOIN task_fix_records r ON r.id = rf.record_id JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?",
  );

  const completedAtOf = (taskId: number, side: ReviewSide): string | null =>
    (selectCompletedOf.get(taskId, side) as { completed_at: string | null } | undefined)?.completed_at ?? null;
  const current = (taskId: number, side: ReviewSide): FixRecordFacts | undefined =>
    currentFixRecordOf(records.list("task_id = ? AND side = ?", [taskId, side]), side, completedAtOf(taskId, side));
  const targetsOf = (recordId: number): Set<number> => new Set((selectTargetsOf.all(recordId) as { finding_id: number }[]).map((r) => r.finding_id));
  /** 件数の要約で数える対象（状態の大グループの側の、いまの修正の記録。なければ null） */
  const countedTargetsOf = (taskId: number, state: TaskState): Set<number> | null => {
    const record = current(taskId, countSideOf(state));
    return record ? targetsOf(record.id) : null;
  };

  return {
    /** その側のいまの修正の記録（なければ undefined） */
    current,
    create: (taskId: number, side: ReviewSide, now: string): FixRecordFacts => records.insert({ task_id: taskId, side, created_at: now }),
    /**
     * 記録の対象を ☑ に合わせる（範囲 scope の ☑ の指摘を足し、☑ が外れた未対応を外す。直し終えたものは ☑ が自動で外れても残す:
     * 分子に数えるため）
     */
    sync(recordId: number, taskId: number, scope: readonly ReviewSide[]): void {
      const targets = targetsOf(recordId);
      for (const f of (selectFactsOf.all(taskId) as FactRow[]).map(factOf)) {
        if (f.status !== "open") continue;
        if (f.selected_for_fix && scope.includes(f.side)) insertTarget.run(recordId, f.id);
        else if (!f.selected_for_fix && targets.has(f.id)) deleteTarget.run(recordId, f.id);
      }
    },
    /** 件数の要約（状態の大グループの側の、いまの修正の記録で数える） */
    countsOf: (taskId: number, state: TaskState): FindingCounts =>
      findingCountsOf(state, (selectFactsOf.all(taskId) as FactRow[]).map(factOf), countedTargetsOf(taskId, state)),
    /** 件数の要約で数える対象の指摘の ID（記録がなければ空） */
    targetIdsOf: (taskId: number, state: TaskState): number[] => [...(countedTargetsOf(taskId, state) ?? [])],
    /** プロジェクトのタスクごとの件数の要約（指摘のないタスクは入らない。states はタスクの ID ごとの状態） */
    countsIn(projectId: number, states: ReadonlyMap<number, TaskState>): Map<number, FindingCounts> {
      const facts = new Map<number, ReturnType<typeof factOf>[]>();
      for (const r of selectFactsIn.all(projectId) as FactRow[]) facts.set(r.task_id, [...(facts.get(r.task_id) ?? []), factOf(r)]);
      const recordsOf = new Map<number, RecordRow[]>();
      for (const r of selectRecordsIn.all(projectId) as RecordRow[]) recordsOf.set(r.task_id, [...(recordsOf.get(r.task_id) ?? []), r]);
      // 同じタスクと側の、いちばん新しい完了（ID の順に読み、後のもので上書きする）
      const completed = new Map<string, string | null>();
      for (const r of selectCompletedIn.all(projectId) as { task_id: number; side: ReviewSide; completed_at: string | null }[]) completed.set(`${r.task_id}:${r.side}`, r.completed_at);
      const targets = new Map<number, Set<number>>();
      for (const r of selectTargetsIn.all(projectId) as { record_id: number; finding_id: number }[]) targets.set(r.record_id, (targets.get(r.record_id) ?? new Set()).add(r.finding_id));
      const out = new Map<number, FindingCounts>();
      for (const [taskId, list] of facts) {
        const state = states.get(taskId);
        if (state === undefined) continue;
        const side = countSideOf(state);
        const record = currentFixRecordOf(recordsOf.get(taskId) ?? [], side, completed.get(`${taskId}:${side}`) ?? null);
        out.set(taskId, findingCountsOf(state, list, record ? (targets.get(record.id) ?? new Set()) : null));
      }
      return out;
    },
  };
}
