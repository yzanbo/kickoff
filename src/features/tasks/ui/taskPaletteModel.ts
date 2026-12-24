// ⌘K の「タスク」の行の計算（純粋）: 全プロジェクトの番号の付いたタスク（タスク候補・取り込み待ちは入れない）。
// 番号（「0063」「63」）・名前・フォルダの名前で探し、同じ番号がいくつものプロジェクトにあれば、このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のものを先にする
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import type { TaskIndexEntry } from "@shared/tasks/types";
import type { ToolViewOpenRequest } from "@/features/projects/ui";

/** 「タスク」の画面でその 1 件を開く頼み（by = 利用者が開くか、AI が open_tool_view で開くか） */
export const taskRequest = (number: number, by: "user" | "ai"): ToolViewOpenRequest => ({ kind: "task", number, by });

/** AI の open_tool_view で 1 件を開く頼み（利用者が見たとは限らないので、「✓ 待ちが終わりました」を消さない） */
export const aiTaskRequest = (item: { number: number }): ToolViewOpenRequest => taskRequest(item.number, "ai");

/** 頼みを受けた「タスク」の画面がすること（open = 利用者が開いた・reveal = 見せるだけで「✓」を消さない・list = 一覧） */
export type TaskRequestMove = { to: "open" | "reveal"; number: number } | { to: "list" };

/** この画面への頼みでなければ null */
export function taskRequestMove(asked: ToolViewOpenRequest): TaskRequestMove | null {
  if (asked.kind === "task") return { to: asked.by === "ai" ? "reveal" : "open", number: asked.number };
  return asked.kind === "taskList" ? { to: "list" } : null;
}

/** ⌘K のタスクの 1 行 */
export interface PaletteTaskRow {
  key: string;
  projectId: number;
  number: number;
  /** 照合の名前（タスクの名前） */
  text: string;
  /** ほかの言い方（番号の 2 つの書き方・番号つきの名前・フォルダの名前） */
  aliases: string[];
  /** 行に出す名前（番号つき） */
  label: string;
  state: TaskState;
  /** このウィンドウのプロジェクトのタスク（ぴったり合ったとき、同じ番号のほかのプロジェクトのタスクより先） */
  exactFirst: boolean;
}

/**
 * タスクの行（known: まだあるプロジェクトか。消した・知らないプロジェクトのタスクは出さない。windowProject: このウィンドウのプロジェクト）。
 * 並びはこのウィンドウのプロジェクトのタスクを先に、あとは届いた順（プロジェクト・番号の順）。同じ点数の行もこの順で並ぶ
 */
export function paletteTaskRows(entries: readonly TaskIndexEntry[], known: (projectId: number) => boolean, windowProject: number | undefined): PaletteTaskRow[] {
  const rows = entries
    .filter((e) => known(e.project_id))
    .map((e): PaletteTaskRow => {
      const number = formatTaskNumber(e.number);
      return {
        key: `task-${e.project_id}-${e.number}`,
        projectId: e.project_id,
        number: e.number,
        text: e.name,
        aliases: [number, String(e.number), `${number} ${e.name}`, `${number}_${e.name}`],
        label: `${number} ${e.name}`,
        state: e.state,
        exactFirst: e.project_id === windowProject,
      };
    });
  return [...rows.filter((r) => r.exactFirst), ...rows.filter((r) => !r.exactFirst)];
}
