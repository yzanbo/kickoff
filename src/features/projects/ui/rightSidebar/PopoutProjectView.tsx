import { useEffect } from "react";
import { isCommonProject } from "@shared/projects/kinds";
import { popoutPath } from "@/foundation/ui/navigation/popout";
import { RouteContext } from "@/foundation/ui/navigation/router";
import { postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { useMainWindowRoute } from "@/foundation/ui/navigation/useMainWindowRoute";
import { ownScopedPanelsOnly } from "@/features/panel/ui";
import { canShowProjectView, projectViewOf } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { SideViewBody } from "./SideViewBody";
import { canOpenViewWindow, viewWindowScope } from "./viewWindow";

/**
 * 右サイドバーの画面だけの別ウィンドウの中身（右端の列の右クリック・⇧クリック）。右サイドバーと同じ SideViewBody を、ウィンドウいっぱいに 1 つだけ描く。
 * 作業場所に付く画面は、メインのウィンドウで開いているチャットの作業場所に付いていく（いまの画面は mainRoute で届く）。
 * このウィンドウが書く欄はこの画面の範囲（viewWindowScope）だけにする（メインの右サイドバー・ほかのウィンドウの開いたタブを、読み込んだときの古い写しで上書きしない）
 */
export function PopoutProjectView({ route }: { route: { projectId: number; view: string } }) {
  const { projectId, view } = route;
  const mainRoute = useMainWindowRoute((open) => postWindowMessage("viewWindow", { key: popoutPath({ kind: "view", projectId, view }), open }));
  useEffect(() => ownScopedPanelsOnly(viewWindowScope(projectId, view)), [projectId, view]);
  const { projectsById, missing } = useProjects();
  const project = projectsById.get(projectId);
  const def = projectViewOf(view);
  if (missing(projectId)) return <div className="popout-body page muted">このプロジェクトはもうありません。</div>;
  if (!project) return <div className="popout-body page muted">読み込み中…</div>;
  if (!def || !def.places.includes("rightSidebar") || !canOpenViewWindow(def) || !canShowProjectView(def, isCommonProject(project))) {
    return <div className="popout-body page muted">この画面は別ウィンドウでは開けません。</div>;
  }
  return (
    <RouteContext.Provider value={mainRoute}>
      <div className="popout-body popout-view-window">
        <SideViewBody project={project} def={def} windowed />
      </div>
    </RouteContext.Provider>
  );
}
