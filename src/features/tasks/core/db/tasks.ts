// タスクの管理の情報の店（tasks・task_numbers・task_refs。ステップは steps.ts）。知らせ（SSE の tasks）と控えは service.ts が出す
import type { DatabaseSync } from "node:sqlite";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";
import type { TaskWorkplaceKind } from "@shared/tasks/workplace";
import { remapPrefix } from "@shared/foundation/path";
import type { Clock } from "@/foundation/core/clock";
import { pathOrInside } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { taskRefsTable, tasksTable } from "@/features/tasks/core/tables";

export type TaskRow = ReturnType<ReturnType<typeof tasksTable.on>["list"]>[number];
type RefRow = ReturnType<ReturnType<typeof taskRefsTable.on>["list"]>[number];

/** 作るときに決める項目（取り込みは控え・印の状態で作る） */
export interface NewTaskRow {
  project_id: number;
  number: number;
  folder: string;
  state: TaskState;
  cancel_reason?: string | null;
  /** 実装した作業場所の種類・ワークツリーパス（未記録は null） */
  impl_workplace_kind?: TaskWorkplaceKind | null;
  impl_worktree_path?: string | null;
  state_changed_at?: string;
}

const toRef = ({ id, kind, target, memo }: RefRow): TaskRef => ({ id, kind, target, memo });

export function createTaskStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const tasks = tasksTable.on(db);
  const refs = taskRefsTable.on(db);
  // パスとフォルダの中の条件の文は列だけで決まるので、店を作るときに 1 回だけ用意する（値は引くたびに渡す）
  const selectNoteRefsUnder = db.prepare(
    `SELECT r.id, r.task_id, r.target FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.kind = 'note' AND ${pathOrInside("r.target", "").sql}`,
  );
  /** そのプロジェクトの、ノート rel（フォルダならその中）を指す参考資料 */
  const noteRefsUnder = (projectId: number, rel: string) => selectNoteRefsUnder.all(projectId, ...pathOrInside("r.target", rel).values) as { id: number; task_id: number; target: string }[];
  const selectNext = db.prepare("SELECT next_number FROM task_numbers WHERE project_id = ?");
  // 次の番号は進めるだけ（小さい番号で書いても戻さない。使った番号を使い直さないため）
  const raiseNext = db.prepare("INSERT INTO task_numbers (project_id, next_number) VALUES (?, ?) ON CONFLICT (project_id) DO UPDATE SET next_number = MAX(next_number, excluded.next_number)");
  const selectStepTexts = db.prepare("SELECT s.task_id, s.text FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.project_id = ?");
  const selectRefMemos = db.prepare("SELECT r.task_id, r.memo AS text FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?");
  const deleteRefs = db.prepare("DELETE FROM task_refs WHERE task_id = ?");

  return {
    get: (projectId: number, number: number): TaskRow | undefined => tasks.one("project_id = ? AND number = ?", [projectId, number]),
    byId: (id: number): TaskRow | undefined => tasks.get(id),
    /** 覚えたフォルダの名前のタスク（ノートのチャットのノートがどのタスクのフォルダの中か） */
    byFolder: (projectId: number, folder: string): TaskRow | undefined => tasks.one("project_id = ? AND folder = ?", [projectId, folder]),
    list: (projectId: number): TaskRow[] => tasks.list("project_id = ?", [projectId]),
    /** 全プロジェクトのタスク（プロジェクト・番号の順） */
    listAll: (): TaskRow[] => tasks.list().sort((a, b) => a.project_id - b.project_id || a.number - b.number),
    /** 次に付ける番号（覚えた次の番号と、floor = フォルダ・控えのいちばん大きい番号の次の、大きいほう） */
    nextNumber(projectId: number, floor: number): number {
      const row = selectNext.get(projectId) as { next_number: number } | undefined;
      return Math.max(row?.next_number ?? 1, floor);
    },
    insert(row: NewTaskRow): TaskRow {
      return tx(db, () => {
        const inserted = tasks.insert({ ...row, state_changed_at: row.state_changed_at ?? clock.iso() });
        raiseNext.run(row.project_id, row.number + 1);
        return inserted;
      });
    },
    update: (
      id: number,
      patch: Partial<Pick<TaskRow, "folder" | "state" | "cancel_reason" | "impl_workplace_kind" | "impl_worktree_path" | "state_changed_at" | "worker_chat_id" | "worker_chat_at" | "last_request_number" | "request_number" | "cleanup_notice_at" | "cleanup_notice_chat_id" | "waits_ended_at">>,
    ): TaskRow => tasks.update(id, patch),
    /** 作業を頼まれたチャットか片付けの知らせのある全プロジェクトのタスク（ロックと片付けの知らせの作業中を求め直す。青の状態・完了確認と、AI が完了・取消にしたまま人が片付けていないタスクだけ） */
    watched: (): TaskRow[] => tasks.list("worker_chat_id IS NOT NULL OR cleanup_notice_at IS NOT NULL OR state = 'done_checking'"),
    /** 作業を頼まれたチャットのある全プロジェクトのタスク（チャットに添える進みを見張る） */
    worked: (): TaskRow[] => tasks.list("worker_chat_id IS NOT NULL"),
    /** そのチャットのどれかが作業を頼まれたチャットのタスク（全プロジェクト。worker_chat_id の索引で引く） */
    workedBy: (chatIds: readonly number[]): TaskRow[] => (chatIds.length === 0 ? [] : tasks.list(`worker_chat_id IN (${chatIds.map(() => "?").join(", ")})`, [...chatIds])),
    remove: (id: number): boolean => tasks.remove(id),
    /** タスクごとの、探す文（ステップの文と参考資料のメモ。プロジェクトのぶんを 2 つの問い合わせで引く） */
    searchTexts(projectId: number): Map<number, (string | null)[]> {
      const out = new Map<number, (string | null)[]>();
      for (const r of [...selectStepTexts.all(projectId), ...selectRefMemos.all(projectId)] as { task_id: number; text: string | null }[]) {
        const texts = out.get(r.task_id);
        if (texts) texts.push(r.text);
        else out.set(r.task_id, [r.text]);
      }
      return out;
    },
    refs: {
      list: (taskId: number): TaskRef[] => refs.list("task_id = ?", [taskId]).map(toRef),
      get(taskId: number, id: number): TaskRef | undefined {
        const row = refs.get(id);
        return row && row.task_id === taskId ? toRef(row) : undefined;
      },
      add: (taskId: number, kind: TaskRefKind, target: string, memo: string | null): TaskRef => toRef(refs.insert({ task_id: taskId, kind, target, memo })),
      setMemo: (id: number, memo: string | null): TaskRef => toRef(refs.update(id, { memo })),
      remove: (id: number): boolean => refs.remove(id),
      /** 控えから戻す（いまの参考資料を消して書き直す） */
      restore(taskId: number, list: readonly { kind: TaskRefKind; target: string; memo: string | null }[]): void {
        tx(db, () => {
          deleteRefs.run(taskId);
          for (const r of list) refs.insert({ task_id: taskId, kind: r.kind, target: r.target, memo: r.memo });
        });
      },
      /** ノートを動かしたあと、そのノート（フォルダならその中）を指す参考資料を付け替える（付け替えたタスクの ID） */
      moveNote(projectId: number, from: string, to: string): number[] {
        const rows = noteRefsUnder(projectId, from);
        for (const r of rows) refs.update(r.id, { target: remapPrefix(r.target, from, to) });
        return [...new Set(rows.map((r) => r.task_id))];
      },
      /** そのノート（フォルダならその中）を指す参考資料のあるタスクの ID（ゴミ箱へ入れた・ほかのプロジェクトへ動かしたあと、1 件の画面に取り直させる） */
      taskIdsPointingAt: (projectId: number, rel: string): number[] => [...new Set(noteRefsUnder(projectId, rel).map((r) => r.task_id))],
    },
  };
}
