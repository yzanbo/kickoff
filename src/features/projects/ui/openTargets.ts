// プロジェクトの画面を開く行き先（open({ kind: "projectView" })。⌘⇧F の検索・ノートのチップ・メニューバーなど）。
// 真ん中に置ける画面（ボード・チャット）はその URL へ移り、ほかの画面はツールパネルで見せる
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { navigate, type ProjectViewId } from "@/foundation/ui/navigation/router";
import { projectViewOf } from "./projectViews";
import { openToolView } from "./toolPanel/toolViewOpenRequests";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** プロジェクトの画面（view は画面の表の名前） */
    projectView: { projectId: number; view: ProjectViewId };
  }
}

export const projectViewTarget: OpenTargetHandler<"projectView"> = {
  kind: "projectView",
  open({ projectId, view }, { replace }) {
    if (projectViewOf(view)?.places.includes("center") ?? true) navigate({ name: "project", id: projectId, tab: view }, { replace });
    else openToolView(projectId, view, null, { replace });
    return true;
  },
};
