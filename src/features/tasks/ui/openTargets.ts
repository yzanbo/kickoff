// タスクを開く行き先（open({ kind: "task" })。ツールパネルの「タスク」でその 1 件を開く。下の機能（チャットの見出しの番号・状態のチップ）も import なしで開ける）
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { writeSetting } from "@/foundation/ui/storage";
import { openToolView } from "@/features/projects/ui";
import { tasksView } from "./projectViews";
import { storage } from "./storage";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** プロジェクトのタスク（number はプロジェクトの中のタスクの番号） */
    task: { projectId: number; number: number };
  }
}

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** タスクの画面でその 1 件を開く（⌘K。ツールパネル・画面だけの別ウィンドウの、開いている 1 件にする） */
    task: { number: number };
  }
}

export const taskTarget: OpenTargetHandler<"task"> = {
  kind: "task",
  open({ projectId, number }, { replace }) {
    // 開く 1 件は、ツールパネルのタスクの画面が覚える番号に入れる（保存はウィンドウをまたいで届くので、ツールパネルを別ウィンドウへ移していても同じ 1 件を開く）
    writeSetting(storage.settings.panelOpen(projectId), number);
    openToolView(projectId, tasksView.id, null, { replace });
    return true;
  },
};
