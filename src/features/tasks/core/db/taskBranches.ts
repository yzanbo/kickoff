// タスクで使ったワークツリーのブランチの記録（task_branches）の店。いつ・何を書くかの決まりは ../branches が持つ
import type { DatabaseSync } from "node:sqlite";
import { tx } from "@/foundation/core/db/tx";
import { taskBranchesTable } from "@/features/tasks/core/tables";

/** ブランチの記録 1 つ（控えにもこの形で書く） */
export interface TaskBranchRecord {
  name: string;
  /** 記録したときの先のコミット（読めなければ null） */
  tip: string | null;
  /** 追いかけ先のリモートとブランチ（なければ・読めなければ、どちらも null） */
  remote: string | null;
  remote_branch: string | null;
  /** 記録したときの GitHub 側の相手のリポジトリ（「ホスト/持ち主/名前」。GitHub でなければ null） */
  remote_repo: string | null;
  recorded_at: string;
}

type BranchRow = ReturnType<ReturnType<typeof taskBranchesTable.on>["list"]>[number];

const toRecord = ({ name, tip, remote, remote_branch, remote_repo, recorded_at }: BranchRow): TaskBranchRecord => ({ name, tip, remote, remote_branch, remote_repo, recorded_at });

export function createTaskBranchStore(db: DatabaseSync) {
  const branches = taskBranchesTable.on(db);
  const deleteAll = db.prepare("DELETE FROM task_branches WHERE task_id = ?");
  const rowOf = (taskId: number, name: string) => branches.one("task_id = ? AND name = ?", [taskId, name]);

  return {
    list: (taskId: number): TaskBranchRecord[] => branches.list("task_id = ?", [taskId]).map(toRecord),
    get(taskId: number, name: string): TaskBranchRecord | undefined {
      const row = rowOf(taskId, name);
      return row && toRecord(row);
    },
    /** その名前のブランチの記録があるタスク（どのプロジェクトのものも）と、記録した先・リポジトリ */
    named: (name: string): Pick<BranchRow, "task_id" | "tip" | "remote_repo">[] => branches.list("name = ?", [name]).map(({ task_id, tip, remote_repo }) => ({ task_id, tip, remote_repo })),
    /** 同じ名前の行があれば書き替え、なければ足す */
    put(taskId: number, record: TaskBranchRecord): void {
      tx(db, () => {
        const row = rowOf(taskId, record.name);
        if (row) branches.update(row.id, { ...record });
        else branches.insert({ task_id: taskId, ...record });
      });
    },
    /** 控えから復元する（同じ名前が重なっていたら、先に来たものを残す） */
    restore(taskId: number, records: readonly TaskBranchRecord[]): void {
      tx(db, () => {
        deleteAll.run(taskId);
        const seen = new Set<string>();
        for (const record of records) {
          if (seen.has(record.name)) continue;
          seen.add(record.name);
          branches.insert({ task_id: taskId, ...record });
        }
      });
    },
  };
}
