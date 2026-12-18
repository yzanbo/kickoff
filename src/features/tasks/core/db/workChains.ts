// 一続きの作業の印の店（task_work_chains）: AI がこのタスクの青の状態へ移した・作業の書き込みをした一続きの作業（chat の WorkChain の ID）。
// 止まった作業を取り消すかを決めるときに読む（stoppedWorkModel.ts）。タスクを消したら消え、控えには入れない（一続きの作業はこの Mac の chat のもの）
import type { DatabaseSync } from "node:sqlite";

export function createWorkChainMarks(db: DatabaseSync) {
  return {
    /** 印を付ける（もう付いていれば何もしない） */
    add(taskId: number, chainId: string): void {
      db.prepare("INSERT OR IGNORE INTO task_work_chains (task_id, chain_id) VALUES (?, ?)").run(taskId, chainId);
    },
    /** そのタスクの印の付いた一続きの作業の ID */
    of(taskId: number): Set<string> {
      const rows = db.prepare("SELECT chain_id FROM task_work_chains WHERE task_id = ?").all(taskId) as { chain_id: string }[];
      return new Set(rows.map((r) => r.chain_id));
    },
  };
}
