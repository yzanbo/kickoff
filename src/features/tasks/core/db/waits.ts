// 完了待ち（task_waits）の店。相手の名前と状態は、読むたびに同じプロジェクトのタスクから番号で引く（保存しない = 相手が変わっても書き直さずに済み、食い違わない）。
// 付けてよいかの決まりは ../waitEdits.ts と @shared/tasks/waits が持つ
import type { DatabaseSync } from "node:sqlite";
import type { TaskState } from "@shared/chat/chatTask";
import { taskNameOf } from "@shared/tasks/names";
import type { TaskWait, WaitEdge } from "@shared/tasks/waits";
import type { Clock } from "@/foundation/core/clock";
import { taskWaitsTable } from "./waitsTable";

/** 引いた行（folder と state は相手のもの。相手がいなければどちらも null） */
interface WaitRow {
  id: number;
  task_id: number;
  number: number;
  reason: string | null;
  created_at: string;
  folder: string | null;
  state: TaskState | null;
}

/** 完了を待っている側のタスク */
export interface WaiterRow {
  id: number;
  number: number;
  folder: string;
  state: TaskState;
}

const toWait = ({ id, number, reason, created_at, folder, state }: WaitRow): TaskWait => ({ id, number, name: folder === null ? null : taskNameOf(folder), state, reason, created_at });

const SELECT_WAITS = `SELECT w.id, w.task_id, w.target_number AS number, w.reason, w.created_at, target.folder, target.state
  FROM task_waits w JOIN tasks waiter ON waiter.id = w.task_id
  LEFT JOIN tasks target ON target.project_id = waiter.project_id AND target.number = w.target_number`;

export function createWaitStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const waits = taskWaitsTable.on(db);
  const selectOfTask = db.prepare(`${SELECT_WAITS} WHERE w.task_id = ? ORDER BY w.target_number`);
  const selectOfProject = db.prepare(`${SELECT_WAITS} WHERE waiter.project_id = ? ORDER BY w.target_number`);
  const selectEdges = db.prepare('SELECT waiter.number AS "from", w.target_number AS "to" FROM task_waits w JOIN tasks waiter ON waiter.id = w.task_id WHERE waiter.project_id = ?');
  const selectWaiters = db.prepare(
    "SELECT waiter.id, waiter.number, waiter.folder, waiter.state FROM task_waits w JOIN tasks waiter ON waiter.id = w.task_id WHERE w.target_number = ? AND waiter.project_id = ? ORDER BY waiter.number",
  );

  return {
    /** 1 つのタスクの待ち（相手の番号の順） */
    list: (taskId: number): TaskWait[] => (selectOfTask.all(taskId) as unknown as WaitRow[]).map(toWait),
    /** プロジェクトの待ちを、待つ側のタスクの ID ごとに分けたもの（一覧でタスクごとに引かないため） */
    ofProject(projectId: number): Map<number, TaskWait[]> {
      const out = new Map<number, TaskWait[]>();
      for (const row of selectOfProject.all(projectId) as unknown as WaitRow[]) {
        const list = out.get(row.task_id);
        if (list) list.push(toWait(row));
        else out.set(row.task_id, [toWait(row)]);
      }
      return out;
    },
    /** プロジェクトの待ちのつながり（待ち合いの検査。終わった待ちの記録も入る） */
    edges: (projectId: number): WaitEdge[] => (selectEdges.all(projectId) as unknown as WaitEdge[]).map(({ from, to }) => ({ from, to })),
    /** その番号のどれかの完了を待っているタスク（重ねない） */
    waitersOf(projectId: number, numbers: readonly number[]): WaiterRow[] {
      const found = new Map<number, WaiterRow>();
      for (const number of numbers) for (const row of selectWaiters.all(number, projectId) as unknown as WaiterRow[]) found.set(row.id, { ...row });
      return [...found.values()];
    },
    /** 足す（createdAt は控えから戻すとき。省けばいま） */
    add: (taskId: number, target: number, reason: string | null, createdAt?: string): number => waits.insert({ task_id: taskId, target_number: target, reason, created_at: createdAt ?? clock.iso() }).id,
    setReason: (id: number, reason: string | null): void => void waits.update(id, { reason }),
    remove: (id: number): boolean => waits.remove(id),
  };
}
