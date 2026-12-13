import { useEffect } from "react";
import { isCommonProject } from "@shared/projects/kinds";
import { popoutPath } from "@/foundation/ui/navigation/popout";
import { RouteContext } from "@/foundation/ui/navigation/router";
import { postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { useMainWindowRoute } from "@/foundation/ui/navigation/useMainWindowRoute";
import { ownScopedPanelsOnly } from "@/features/panel/ui";
import { canShowProjectView, projectViewOf } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { ToolViewBody } from "./ToolViewBody";
import { DeclareToolPanelPlace } from "./PopoutToolPanel";
import { canOpenViewWindow, viewWindowScope } from "./viewWindow";
import { useOpenedHere } from "@/features/palette/ui";
import { viewRecentRef } from "@/features/projects/ui/recentRefs";

/**
 * ツールパネルの画面だけの別ウィンドウの中身（ツールバーの右クリック・⌘クリック）。ツールパネルと同じ ToolViewBody を、ウィンドウいっぱいに 1 つだけ描く。
 * 作業場所に付く画面は、メインのウィンドウで開いているチャットの作業場所に付いていく（いまの画面は mainRoute で届く）。
 * このウィンドウが書く欄はこの画面の範囲（viewWindowScope）だけにする（メインのツールパネル・ほかのウィンドウの開いたタブを、読み込んだときの古い写しで上書きしない）
 */
export function PopoutProjectView({ route }: { route: { projectId: number; view: string } }) {
  const { projectId, view } = route;
  const mainRoute = useMainWindowRoute((open) => postWindowMessage("viewWindow", { key: popoutPath({ kind: "view", projectId, view }), open }));
  useEffect(() => ownScopedPanelsOnly(viewWindowScope(projectId, view)), [projectId, view]);
  const { projectsById, missing } = useProjects();
  const project = projectsById.get(projectId);
  const def = projectViewOf(view);
  const shows = project !== undefined && def !== undefined && def.places.includes("toolPanel") && canOpenViewWindow(def) && canShowProjectView(def, isCommonProject(project));
  // 見せている間は「いま見ているもの」（このウィンドウの ⌘K）にして、開いたことを覚える
  useOpenedHere(shows ? viewRecentRef(projectId, view) : null);
  if (missing(projectId)) return <div className="popout-body page muted">このプロジェクトはもうありません。</div>;
  if (!project) return <div className="popout-body page muted">読み込み中…</div>;
  if (!def || !shows) {
    return <div className="popout-body page muted">この画面は別ウィンドウでは開けません。</div>;
  }
  return (
    <RouteContext.Provider value={mainRoute}>
      <DeclareToolPanelPlace projectId={projectId} follows={def.followsWorkplace === true} />
      <div className="popout-body">
        <ToolViewBody project={project} def={def} windowed />
      </div>
    </RouteContext.Provider>
  );
}
