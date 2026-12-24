// ステップとステップのリストの店（task_steps・task_step_lists）。並びはタスクの中で 1 本で、リストごとの並びはそこから選んで読む
import type { DatabaseSync } from "node:sqlite";
import type { StepListKind, TaskStepList } from "@shared/tasks/steps";
import type { Actor, TaskStep } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskStepListsTable, taskStepsTable } from "@/features/tasks/core/tables";

type StepRow = ReturnType<ReturnType<typeof taskStepsTable.on>["list"]>[number];
type ListRow = ReturnType<ReturnType<typeof taskStepListsTable.on>["list"]>[number];

/** いまのリストの行の数とチェックした数と、そのリストの種類と番号 */
export type StepCount = { total: number; checked: number; list: Pick<TaskStepList, "kind" | "number"> };

/** 足す位置（top = 先頭・end = いちばん下・after = その行の後ろ・before = その行の前。並びはタスクの中で 1 本なので、端はタスクの中の端に置けば、リストの中でも端になる） */
export type StepPlace = "top" | "end" | { after: number } | { before: number };

/** 控えから戻すリスト（作った順） */
export type RestoredList = Pick<TaskStepList, "kind" | "number" | "finding_count" | "created_at" | "used_at" | "confirmed_at">;

/** 控えから戻すステップ（並びは渡した順。list は戻すリストの何番目か） */
export interface RestoredStep {
  text: string;
  list: number;
  goal: boolean;
  checked_at: string | null;
  checked_by: Actor | null;
}

const toStep = ({ id, text, list_id, is_goal, checked_at, checked_by }: StepRow): TaskStep => ({ id, text, list_id, is_goal, checked_at, checked_by });
const toList = ({ id, kind, number, finding_count, created_at, used_at, confirmed_at }: ListRow): TaskStepList => ({ id, kind, number, finding_count, created_at, used_at, confirmed_at });

export function createStepStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const steps = taskStepsTable.on(db);
  const lists = taskStepListsTable.on(db);
  // 数えるのは、いまのリスト（最後に使い始めたもの。同じ時刻なら後に作ったもの。currentStepList と同じ）の行だけ（ほかのリストは残すが、進みには入れない）
  const COUNTS =
    "SELECT s.task_id, l.kind, l.number, COUNT(*) AS total, COUNT(s.checked_at) AS checked" +
    " FROM task_steps s JOIN tasks t ON t.id = s.task_id JOIN task_step_lists l ON l.id = s.list_id" +
    " WHERE s.list_id = (SELECT c.id FROM task_step_lists c WHERE c.task_id = s.task_id ORDER BY c.used_at DESC, c.id DESC LIMIT 1)";
  const selectCounts = db.prepare(`${COUNTS} AND t.project_id = ? GROUP BY s.task_id, l.id`);
  const selectCountOf = db.prepare(`${COUNTS} AND t.id = ? GROUP BY s.task_id, l.id`);
  type CountRow = { task_id: number; kind: StepListKind; number: number; total: number; checked: number };
  const toCount = (r: CountRow): StepCount => ({ total: r.total, checked: r.checked, list: { kind: r.kind, number: r.number } });
  const selectNextNumber = db.prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM task_step_lists WHERE task_id = ? AND kind = ?");
  const selectChecked = db.prepare("SELECT 1 AS hit FROM task_steps WHERE list_id = ? AND checked_at IS NOT NULL LIMIT 1");
  const deleteSteps = db.prepare("DELETE FROM task_steps WHERE task_id = ?");
  const deleteLists = db.prepare("DELETE FROM task_step_lists WHERE task_id = ?");

  const goalOf = (listId: number): StepRow | undefined => steps.one("list_id = ? AND is_goal = 1", [listId]);
  /** 印を外す（印は 1 つのリストに 1 つなので、付ける前に外す） */
  const unsetGoal = (listId: number): void => {
    const goal = goalOf(listId);
    if (goal) steps.update(goal.id, { is_goal: false });
  };

  return {
    list: (taskId: number): TaskStep[] => steps.list("task_id = ?", [taskId]).map(toStep),
    /** そのタスクのステップか（ほかのタスクのものは undefined） */
    get(taskId: number, id: number): TaskStep | undefined {
      const row = steps.get(id);
      return row && row.task_id === taskId ? toStep(row) : undefined;
    },
    /** リストの行の、印の行（なければ undefined） */
    goalOf: (listId: number): TaskStep | undefined => {
      const row = goalOf(listId);
      return row && toStep(row);
    },
    /** リストに足す（place の位置。goal なら印を付け、そのリストの前の印は外す） */
    add(taskId: number, text: string, listId: number, place: StepPlace, goal = false): TaskStep {
      return tx(db, () => {
        if (goal) unsetGoal(listId);
        const row = steps.insert({ task_id: taskId, text, list_id: listId, is_goal: goal });
        if (place !== "end") {
          const ids = steps.list("task_id = ?", [taskId]).map((s) => s.id).filter((id) => id !== row.id);
          const at = place === "top" ? 0 : "after" in place ? ids.indexOf(place.after) + 1 : Math.max(0, ids.indexOf(place.before));
          ids.splice(at, 0, row.id);
          steps.reorder(ids, taskId);
        }
        return toStep(steps.get(row.id)!);
      });
    },
    setText: (id: number, text: string): TaskStep => toStep(steps.update(id, { text })),
    /** チェックを入れる（by）・外す（null） */
    check: (id: number, by: Actor | null): TaskStep => toStep(steps.update(id, { checked_at: by ? clock.iso() : null, checked_by: by })),
    /** その行に印を付ける（同じリストの前の印は外す。並びは変えない） */
    setGoal(listId: number, id: number): void {
      tx(db, () => {
        unsetGoal(listId);
        steps.update(id, { is_goal: true });
      });
    },
    /** 印の行がなく、行があれば、いちばん下の行に印を付ける（付けたら true） */
    markBottomGoal(listId: number): boolean {
      if (goalOf(listId)) return false;
      const bottom = steps.list("list_id = ?", [listId]).at(-1);
      if (!bottom) return false;
      steps.update(bottom.id, { is_goal: true });
      return true;
    },
    reorder: (taskId: number, ids: readonly number[]): void => void steps.reorder(ids, taskId),
    remove: (id: number): boolean => steps.remove(id),
    /** タスクごとの、いまのリストの行の数（ないタスクは入らない） */
    counts(projectId: number): Map<number, StepCount> {
      return new Map((selectCounts.all(projectId) as CountRow[]).map((r) => [r.task_id, toCount(r)]));
    },
    /** 1 つのタスクの、いまのリストの行の数（counts の 1 件と同じ。なければ undefined） */
    countOf(taskId: number): StepCount | undefined {
      const r = selectCountOf.get(taskId) as CountRow | undefined;
      return r && toCount(r);
    },
    /** 控えから戻す（いまのリストとステップを消して書き直す） */
    restore(taskId: number, restoredLists: readonly RestoredList[], restoredSteps: readonly RestoredStep[]): void {
      tx(db, () => {
        deleteSteps.run(taskId);
        deleteLists.run(taskId);
        const ids = restoredLists.map((l) => lists.insert({ task_id: taskId, ...l }).id);
        for (const s of restoredSteps) {
          const listId = ids[s.list];
          // リストの合わない控えは読むときに断るので、ここでは来ない（来ても行を捨てる）
          if (listId === undefined) continue;
          steps.insert({ task_id: taskId, text: s.text, list_id: listId, is_goal: s.goal, checked_at: s.checked_at, checked_by: s.checked_at ? s.checked_by : null });
        }
      });
    },
    lists: {
      /** タスクのリスト（作った順） */
      list: (taskId: number): TaskStepList[] => lists.list("task_id = ?", [taskId]).map(toList),
      /** そのタスクのリストか（ほかのタスクのものは undefined） */
      get(taskId: number, id: number): TaskStepList | undefined {
        const row = lists.get(id);
        return row && row.task_id === taskId ? toList(row) : undefined;
      },
      /** 次の番号で作る（番号は種類ごとに 1 から）。作ったリストが、いまのリストになる（usedAt に前の時刻を渡したときを除く） */
      create(taskId: number, kind: StepListKind, findingCount: number | null, at: string, usedAt = at): TaskStepList {
        const { next } = selectNextNumber.get(taskId, kind) as { next: number };
        return toList(lists.insert({ task_id: taskId, kind, number: next, finding_count: findingCount, created_at: at, used_at: usedAt }));
      },
      /** いまのリストにする（状態に入って使い回すとき） */
      use: (id: number, at: string): TaskStepList => toList(lists.update(id, { used_at: at })),
      confirm: (id: number, at: string): TaskStepList => toList(lists.update(id, { confirmed_at: at })),
      setFindingCount: (id: number, count: number): TaskStepList => toList(lists.update(id, { finding_count: count })),
      /** チェックの付いた行があるか（あれば、そのリストで作業を進めたので、次のステップ作成では新しいリストを作る） */
      hasChecked: (id: number): boolean => selectChecked.get(id) !== undefined,
    },
  };
}
