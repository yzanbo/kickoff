// タスクの管理の情報の店（tasks・task_numbers・task_steps・task_refs）。知らせ（SSE の tasks）と控えは service.ts が出す
import type { DatabaseSync } from "node:sqlite";
import type { TaskState } from "@shared/chat/chatTask";
import type { Actor, TaskRef, TaskRefKind, TaskStep } from "@shared/tasks/types";
import { remapPrefix } from "@shared/foundation/path";
import type { Clock } from "@/foundation/core/clock";
import { pathOrInside } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { taskRefsTable, taskStepsTable, tasksTable } from "@/features/tasks/core/schema";

export type TaskRow = ReturnType<ReturnType<typeof tasksTable.on>["list"]>[number];
type StepRow = ReturnType<ReturnType<typeof taskStepsTable.on>["list"]>[number];
type RefRow = ReturnType<ReturnType<typeof taskRefsTable.on>["list"]>[number];

/** 作るときに決める項目（取り込みは控え・印の状態で作る） */
export interface NewTaskRow {
  project_id: number;
  number: number;
  folder: string;
  state: TaskState;
  cancel_reason?: string | null;
  steps_confirmed_at?: string | null;
  state_changed_at?: string;
}

const toStep = ({ id, text, checked_at, checked_by }: StepRow): TaskStep => ({ id, text, checked_at, checked_by });
const toRef = ({ id, kind, target, memo }: RefRow): TaskRef => ({ id, kind, target, memo });

export function createTaskStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const tasks = tasksTable.on(db);
  const steps = taskStepsTable.on(db);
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
  const selectCounts = db.prepare(
    "SELECT task_id, COUNT(*) AS total, COUNT(checked_at) AS checked FROM task_steps WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?) GROUP BY task_id",
  );
  const selectCountOf = db.prepare("SELECT COUNT(*) AS total, COUNT(checked_at) AS checked FROM task_steps WHERE task_id = ?");
  const selectStepTexts = db.prepare("SELECT s.task_id, s.text FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.project_id = ?");
  const selectRefMemos = db.prepare("SELECT r.task_id, r.memo AS text FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?");
  const deleteSteps = db.prepare("DELETE FROM task_steps WHERE task_id = ?");
  const deleteRefs = db.prepare("DELETE FROM task_refs WHERE task_id = ?");

  return {
    get: (projectId: number, number: number): TaskRow | undefined => tasks.one("project_id = ? AND number = ?", [projectId, number]),
    byId: (id: number): TaskRow | undefined => tasks.get(id),
    /** 覚えたフォルダの名前のタスク（ノートのチャットのノートがどのタスクのフォルダの中か） */
    byFolder: (projectId: number, folder: string): TaskRow | undefined => tasks.one("project_id = ? AND folder = ?", [projectId, folder]),
    list: (projectId: number): TaskRow[] => tasks.list("project_id = ?", [projectId]),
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
    update: (id: number, patch: Partial<Pick<TaskRow, "folder" | "state" | "cancel_reason" | "steps_confirmed_at" | "state_changed_at">>): TaskRow => tasks.update(id, patch),
    remove: (id: number): boolean => tasks.remove(id),
    /** タスクごとのステップの数とチェックした数 */
    stepCounts(projectId: number): Map<number, { total: number; checked: number }> {
      const rows = selectCounts.all(projectId) as { task_id: number; total: number; checked: number }[];
      return new Map(rows.map((r) => [r.task_id, { total: r.total, checked: r.checked }]));
    },
    /** 1 つのタスクのステップの数とチェックした数（ステップがなければ undefined。stepCounts の 1 件と同じ） */
    stepCountOf(taskId: number): { total: number; checked: number } | undefined {
      const row = selectCountOf.get(taskId) as { total: number; checked: number };
      return row.total > 0 ? { total: row.total, checked: row.checked } : undefined;
    },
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
    steps: {
      list: (taskId: number): TaskStep[] => steps.list("task_id = ?", [taskId]).map(toStep),
      /** そのタスクのステップか（ほかのタスクのものは undefined） */
      get(taskId: number, id: number): TaskStep | undefined {
        const row = steps.get(id);
        return row && row.task_id === taskId ? toStep(row) : undefined;
      },
      /** 足す（after の後ろ。null なら先頭、undefined なら最後） */
      add(taskId: number, text: string, after?: number | null): TaskStep {
        return tx(db, () => {
          const row = steps.insert({ task_id: taskId, text });
          if (after !== undefined) {
            const ids = steps.list("task_id = ?", [taskId]).map((s) => s.id).filter((id) => id !== row.id);
            const at = after === null ? 0 : ids.indexOf(after) + 1;
            ids.splice(at, 0, row.id);
            steps.reorder(ids, taskId);
          }
          return toStep(steps.get(row.id)!);
        });
      },
      setText: (id: number, text: string): TaskStep => toStep(steps.update(id, { text })),
      /** チェックを入れる（by）・外す（null） */
      check: (id: number, by: Actor | null): TaskStep => toStep(steps.update(id, { checked_at: by ? clock.iso() : null, checked_by: by })),
      reorder: (taskId: number, ids: readonly number[]): void => void steps.reorder(ids, taskId),
      remove: (id: number): boolean => steps.remove(id),
      /** 控えから戻す（いまのステップを消して書き直す） */
      restore(taskId: number, list: readonly { text: string; checked_at: string | null; checked_by: Actor | null }[]): void {
        tx(db, () => {
          deleteSteps.run(taskId);
          for (const s of list) steps.insert({ task_id: taskId, text: s.text, checked_at: s.checked_at, checked_by: s.checked_at ? s.checked_by : null });
        });
      },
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
