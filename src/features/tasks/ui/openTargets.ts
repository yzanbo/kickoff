// タスクを開く行き先（open({ kind: "task" })。ツールパネルの「タスク」でその 1 件を開く。下の機能（チャットの見出しの番号・状態のチップ）も import なしで開ける）
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { openToolView } from "@/features/projects/ui";
import { tasksView } from "./projectViews";
import { taskRequest } from "./taskPaletteModel";
import { showTask } from "./taskPlace";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** プロジェクトのタスク（number はプロジェクトの中のタスクの番号） */
    task: { projectId: number; number: number };
  }
}

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /**
     * タスクの画面でその 1 件を開く（ツールパネル・画面だけの別ウィンドウの、開いている 1 件にする）。by は誰が開くか
     * （ai = open_tool_view。利用者が見たことにならないので、「✓ 待ちが終わりました」を消さない）
     */
    task: { number: number; by: "user" | "ai" };
    /** タスクの画面で一覧を見せる（開いている 1 件・候補のタブ・検索をやめる） */
    taskList: Record<never, never>;
  }
}

/** ツールパネルのタスクの画面で、その 1 件を開く（replace・focus は openToolView のまま。focus はその画面へピントを移す） */
export function openTask(projectId: number, number: number, options: { replace?: boolean; focus?: boolean } = {}): void {
  // 開く 1 件は、ツールパネルのタスクの画面の覚えに入れる（保存はウィンドウをまたいで届くので、ツールパネルを別ウィンドウへ移していても同じ 1 件を開く）
  showTask("panel", projectId, number);
  // 頼みも渡す（利用者が開いたことを画面に伝え、もう出ている 1 件をもう一度開いたときも届くようにするため）
  openToolView(projectId, tasksView.id, taskRequest(number, "user"), options);
}

export const taskTarget: OpenTargetHandler<"task"> = {
  kind: "task",
  open({ projectId, number }, { replace }) {
    openTask(projectId, number, { replace });
    return true;
  },
};
