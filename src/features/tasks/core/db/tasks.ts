// タスクの管理の情報の店（tasks・task_numbers・task_steps・task_refs）。知らせ（SSE の tasks）と控えは service.ts が出す
import type { DatabaseSync } from "node:sqlite";
import type { TaskState } from "@shared/chat/chatTask";
import type { StepKind } from "@shared/tasks/steps";
import type { Actor, TaskRef, TaskRefKind, TaskStep } from "@shared/tasks/types";
import type { TaskWorkplaceKind } from "@shared/tasks/workplace";
import { remapPrefix } from "@shared/foundation/path";
import type { Clock } from "@/foundation/core/clock";
import { pathOrInside } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { taskRefsTable, taskStepsTable, tasksTable } from "@/features/tasks/core/schema";

export type TaskRow = ReturnType<ReturnType<typeof tasksTable.on>["list"]>[number];
type StepRow = ReturnType<ReturnType<typeof taskStepsTable.on>["list"]>[number];
type RefRow = ReturnType<ReturnType<typeof taskRefsTable.on>["list"]>[number];

/** いまの回の、リストごとのステップの数とチェックした数（ステップのないリストは入らない） */
export type RoundCounts = Partial<Record<StepKind, { total: number; checked: number }>>;

/** 控えから戻すステップ（並びは渡した順） */
export interface RestoredStep {
  text: string;
  round: number;
  kind: StepKind;
  checked_at: string | null;
  checked_by: Actor | null;
}

/** 作るときに決める項目（取り込みは控え・印の状態で作る） */
export interface NewTaskRow {
  project_id: number;
  number: number;
  folder: string;
  state: TaskState;
  cancel_reason?: string | null;
  steps_confirmed_at?: string | null;
  /** 省けば 1 回目 */
  round?: number;
  /** 修正後の再レビューが必要か（省けば false） */
  needs_re_review?: boolean;
  /** 実装した作業場所の種類・ワークツリーパス（未記録は null） */
  impl_workplace_kind?: TaskWorkplaceKind | null;
  impl_worktree_path?: string | null;
  state_changed_at?: string;
}

const toStep = ({ id, text, round, kind, checked_at, checked_by }: StepRow): TaskStep => ({ id, text, round, kind, checked_at, checked_by });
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
  // 数えるのはいまの回だけ（前の回のステップは残すが、進み・実行待ちにできるかには入れない）
  const COUNTS = "SELECT s.task_id, s.kind, COUNT(*) AS total, COUNT(s.checked_at) AS checked FROM task_steps s JOIN tasks t ON t.id = s.task_id AND s.round = t.round";
  const selectCounts = db.prepare(`${COUNTS} WHERE t.project_id = ? GROUP BY s.task_id, s.kind`);
  const selectCountOf = db.prepare(`${COUNTS} WHERE t.id = ? GROUP BY s.task_id, s.kind`);
  type CountRow = { task_id: number; kind: StepKind; total: number; checked: number };
  const selectStepTexts = db.prepare("SELECT s.task_id, s.text FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.project_id = ?");
  const selectRefMemos = db.prepare("SELECT r.task_id, r.memo AS text FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?");
  const deleteSteps = db.prepare("DELETE FROM task_steps WHERE task_id = ?");
  const deleteList = db.prepare("DELETE FROM task_steps WHERE task_id = ? AND round = ? AND kind = ?");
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
      patch: Partial<Pick<TaskRow, "folder" | "state" | "cancel_reason" | "steps_confirmed_at" | "round" | "needs_re_review" | "impl_workplace_kind" | "impl_worktree_path" | "state_changed_at">>,
    ): TaskRow => tasks.update(id, patch),
    remove: (id: number): boolean => tasks.remove(id),
    /** タスクごとの、いまの回のリストごとのステップの数（ステップのないタスクは入らない） */
    stepCounts(projectId: number): Map<number, RoundCounts> {
      const out = new Map<number, RoundCounts>();
      for (const r of selectCounts.all(projectId) as CountRow[]) out.set(r.task_id, { ...out.get(r.task_id), [r.kind]: { total: r.total, checked: r.checked } });
      return out;
    },
    /** 1 つのタスクの、いまの回のリストごとのステップの数（stepCounts の 1 件と同じ。ステップがなければ空） */
    stepCountOf(taskId: number): RoundCounts {
      return Object.fromEntries((selectCountOf.all(taskId) as CountRow[]).map((r) => [r.kind, { total: r.total, checked: r.checked }]));
    },
    /** 1 つのタスクの、いまの回の実行のリストのステップの数（0 なら実行待ちにできない。人が移すときと AI が確かめを出すときで同じ） */
    runStepCount(taskId: number): number {
      return (selectCountOf.all(taskId) as CountRow[]).find((r) => r.kind === "run")?.total ?? 0;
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
      /** round 回目の kind のリストに足す（after の後ろ。null なら先頭、undefined なら最後。並びはタスクの中で 1 本なので、先頭はタスクの先頭へ置く） */
      add(taskId: number, text: string, list: { round: number; kind: StepKind }, after?: number | null): TaskStep {
        return tx(db, () => {
          const row = steps.insert({ task_id: taskId, text, round: list.round, kind: list.kind });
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
      /** round 回目の kind のリストを texts で書き直す（チェックも消える。ほかのリストは変えない） */
      replaceList(taskId: number, list: { round: number; kind: StepKind }, texts: readonly string[]): TaskStep[] {
        return tx(db, () => {
          deleteList.run(taskId, list.round, list.kind);
          return texts.map((text) => toStep(steps.insert({ task_id: taskId, text, round: list.round, kind: list.kind })));
        });
      },
      /** 控えから戻す（いまのステップを消して書き直す） */
      restore(taskId: number, list: readonly RestoredStep[]): void {
        tx(db, () => {
          deleteSteps.run(taskId);
          for (const s of list) steps.insert({ task_id: taskId, text: s.text, round: s.round, kind: s.kind, checked_at: s.checked_at, checked_by: s.checked_at ? s.checked_by : null });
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
