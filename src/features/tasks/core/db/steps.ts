// ステップとステップのリストの店（task_steps・task_step_lists）。並びはタスクの中で 1 本で、リスト・回ごとの並びはそこから選んで読む
import type { DatabaseSync } from "node:sqlite";
import type { StepKind, StepListKind, TaskStepList } from "@shared/tasks/steps";
import type { Actor, TaskStep } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskStepListsTable, taskStepsTable } from "@/features/tasks/core/tables";

type StepRow = ReturnType<ReturnType<typeof taskStepsTable.on>["list"]>[number];
type ListRow = ReturnType<ReturnType<typeof taskStepListsTable.on>["list"]>[number];

/** 進みに数えるものの数とチェックした数（run = いまのリストの行・review = いまの回のレビューの観点。ないものは入らない） */
export type StepCounts = Partial<Record<StepKind, { total: number; checked: number }>>;

/** 足す位置（top = 先頭・end = いちばん下・after = その行の後ろ・before = その行の前。並びはタスクの中で 1 本なので、端はタスクの中の端に置けば、リストの中でも端になる） */
export type StepPlace = "top" | "end" | { after: number } | { before: number };

/** 足す先（リストの行はリストの ID、レビューの観点は回。リストの行の回は、足したときのタスクの回を残すだけ） */
export type StepTarget = { kind: "run"; listId: number; round: number } | { kind: "review"; round: number };

/** 控えから戻すリスト（作った順） */
export type RestoredList = Pick<TaskStepList, "kind" | "number" | "finding_count" | "created_at" | "used_at" | "confirmed_at">;

/** 控えから戻すステップ（並びは渡した順。list は戻すリストの何番目か、null = レビューの観点） */
export interface RestoredStep {
  text: string;
  round: number;
  kind: StepKind;
  list: number | null;
  goal: boolean;
  checked_at: string | null;
  checked_by: Actor | null;
}

const toStep = ({ id, text, round, kind, list_id, is_goal, checked_at, checked_by }: StepRow): TaskStep => ({ id, text, round, kind, list_id, is_goal, checked_at, checked_by });
const toList = ({ id, kind, number, finding_count, created_at, used_at, confirmed_at }: ListRow): TaskStepList => ({ id, kind, number, finding_count, created_at, used_at, confirmed_at });

export function createStepStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const steps = taskStepsTable.on(db);
  const lists = taskStepListsTable.on(db);
  // 数えるのは、いまのリスト（最後に使い始めたもの。同じ時刻なら後に作ったもの。currentStepList と同じ）の行と、いまの回のレビューの観点だけ
  // （ほかのリストは残すが、進みには入れない）
  const COUNTS =
    "SELECT s.task_id, s.kind, COUNT(*) AS total, COUNT(s.checked_at) AS checked FROM task_steps s JOIN tasks t ON t.id = s.task_id" +
    " WHERE (s.list_id = (SELECT l.id FROM task_step_lists l WHERE l.task_id = s.task_id ORDER BY l.used_at DESC, l.id DESC LIMIT 1) OR (s.list_id IS NULL AND s.kind = 'review' AND s.round = t.round))";
  const selectCounts = db.prepare(`${COUNTS} AND t.project_id = ? GROUP BY s.task_id, s.kind`);
  const selectCountOf = db.prepare(`${COUNTS} AND t.id = ? GROUP BY s.task_id, s.kind`);
  type CountRow = { task_id: number; kind: StepKind; total: number; checked: number };
  const selectNextNumber = db.prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM task_step_lists WHERE task_id = ? AND kind = ?");
  const selectChecked = db.prepare("SELECT 1 AS hit FROM task_steps WHERE list_id = ? AND checked_at IS NOT NULL LIMIT 1");
  const deleteReview = db.prepare("DELETE FROM task_steps WHERE task_id = ? AND list_id IS NULL AND kind = 'review' AND round = ?");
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
    /** target に足す（place の位置。goal なら印を付け、そのリストの前の印は外す） */
    add(taskId: number, text: string, target: StepTarget, place: StepPlace, goal = false): TaskStep {
      return tx(db, () => {
        const listId = target.kind === "run" ? target.listId : null;
        if (goal && listId !== null) unsetGoal(listId);
        const row = steps.insert({ task_id: taskId, text, round: target.round, kind: target.kind, list_id: listId, is_goal: goal && listId !== null });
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
    /** round 回目のレビューの観点を texts で書き直す（チェックも消える。リストの行は変えない） */
    replaceReview(taskId: number, round: number, texts: readonly string[]): TaskStep[] {
      return tx(db, () => {
        deleteReview.run(taskId, round);
        return texts.map((text) => toStep(steps.insert({ task_id: taskId, text, round, kind: "review" })));
      });
    },
    /** タスクごとの、進みに数えるものの数（ないタスクは入らない） */
    counts(projectId: number): Map<number, StepCounts> {
      const out = new Map<number, StepCounts>();
      for (const r of selectCounts.all(projectId) as CountRow[]) out.set(r.task_id, { ...out.get(r.task_id), [r.kind]: { total: r.total, checked: r.checked } });
      return out;
    },
    /** 1 つのタスクの、進みに数えるものの数（counts の 1 件と同じ。なければ空） */
    countOf(taskId: number): StepCounts {
      return Object.fromEntries((selectCountOf.all(taskId) as CountRow[]).map((r) => [r.kind, { total: r.total, checked: r.checked }]));
    },
    /** 控えから戻す（いまのリストとステップを消して書き直す） */
    restore(taskId: number, restoredLists: readonly RestoredList[], restoredSteps: readonly RestoredStep[]): void {
      tx(db, () => {
        deleteSteps.run(taskId);
        deleteLists.run(taskId);
        const ids = restoredLists.map((l) => lists.insert({ task_id: taskId, ...l }).id);
        for (const s of restoredSteps) {
          const listId = s.list === null ? null : (ids[s.list] ?? null);
          steps.insert({ task_id: taskId, text: s.text, round: s.round, kind: s.kind, list_id: listId, is_goal: s.goal && listId !== null, checked_at: s.checked_at, checked_by: s.checked_at ? s.checked_by : null });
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
      /** 次の番号で作る（番号は種類ごとに 1 から）。作ったリストが、いまのリストになる */
      create(taskId: number, kind: StepListKind, findingCount: number | null, at: string): TaskStepList {
        const { next } = selectNextNumber.get(taskId, kind) as { next: number };
        return toList(lists.insert({ task_id: taskId, kind, number: next, finding_count: findingCount, created_at: at, used_at: at }));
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
