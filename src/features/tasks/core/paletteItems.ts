// AI の画面を開くツール（palette の open_tool_view）に渡す、「タスク」の画面の 1 件（番号で指す）。
// タスクは AI の list_tasks で探せるので、探すツールには出さない。置き場が AI に見せないノートのプロジェクトは断る（list_tasks と同じ）
import type { PaletteAiItems } from "@/features/palette/core/index";
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { taskNameOf } from "@shared/tasks/names";
import { TASKS_VIEW_NAME } from "@shared/tasks/viewNames";
import type { TaskAiViews } from "./aiView";
import type { TaskService } from "./service";

/** AI の渡したタスクの番号（「63」「#63」「0063」。番号で始まるフォルダ名「0063_名前」も。読めなければ null） */
export function taskNumberIn(given: string): number | null {
  const m = /^#?0*(\d{1,6})(?:_.*)?$/.exec(given.trim());
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** palette に登録するもの */
export function taskAiItems(d: { service: Pick<TaskService, "require">; views: Pick<TaskAiViews, "assertVisible">; project(id: number): Project | undefined }): PaletteAiItems {
  return {
    view: TASKS_VIEW_NAME.id,
    help: "タスクの番号（「63」「0063」）。そのタスクの 1 件の画面を開く",
    async resolve(place, item) {
      const number = taskNumberIn(item);
      if (number === null) throw new Error(`タスクの番号「${item}」が読めません（「63」「0063」のように番号で指す。番号は list_tasks で分かる）`);
      const project = d.project(place.projectId);
      if (!project) throw new Error("このチャットのプロジェクトが見つかりません");
      d.views.assertVisible(project);
      const row = d.service.require(project, number);
      return { item: { kind: "task", number }, label: `タスク ${formatTaskNumber(number)}「${taskNameOf(row.folder)}」` };
    },
  };
}
