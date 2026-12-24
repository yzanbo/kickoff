import "@/features/projects/ui/projectContent.css";
import "./ToolViewBody.css";
import { useEffect, useEffectEvent, useRef } from "react";
import { refreshScopeProps } from "@/foundation/ui/kit/refreshKey";
import { MaximizeButton, type PanelFrame } from "@/features/panel/ui";
import type { Project } from "@shared/projects/types";
import type { ProjectViewDef } from "@/features/projects/ui/projectViews";
import { ProjectViewHost } from "@/features/projects/ui/ProjectViewHost";
import { followRequestStep, type FollowedRequest } from "./followRequest";
import { InToolPanelContext } from "./inToolPanel";
import { takeToolViewOpenRequest, useToolViewOpenRequest } from "./toolViewOpenRequests";
import { useToolPanelWorktree } from "./useToolPanelWorktree";
import { projectViewSurface, useLeaveGuard } from "@/features/projects/ui/viewLeave";

/**
 * ツールパネルの中身 1 つ（画面の表の画面をそのまま描く。ProjectViewHost）。
 * 作業場所に付く画面（ファイル・検索・変更・履歴・DB）は、真ん中に開いているチャットの作業場所に付いていく（useToolPanelWorktree）。開いたファイルのタブは作業場所ごとに覚える。
 * ノート・ファイルのタブの欄は、ツールパネルだけの範囲（画面の部品が place から決める）。
 * ほかから開くよう頼まれた 1 件（toolViewOpenRequests。種類は toolViewRequest と上の機能が足したもの）は 1 回だけ渡す。
 * 作業場所に付く画面は、頼みのものがある作業場所へ先に切り替える（画面に渡して片付けるのは、その作業場所を見せてから。ProjectViewHost）。切り替えをやめた・別の作業場所を開いたら、頼みは捨てる（followRequestStep）
 */
export function ToolViewContent({ project, def, frame, windowed, visible }: { project: Project; def: ProjectViewDef; frame?: PanelFrame; windowed?: boolean; visible?: boolean }) {
  const projectId = project.id;
  const [following, setWorktree] = useToolPanelWorktree(projectId);
  // 作業場所を替える前に（中の切り替え・真ん中のチャットに付いていくとき）、中の書きかけ（DB の表の変更など）を聞く（やめたら元の作業場所のまま）
  const worktree = useLeaveGuard(following, () => projectViewSurface({ place: "toolPanel", projectId, view: def.id }), setWorktree, "作業場所を切り替えます。");
  const request = useToolViewOpenRequest(projectId, def.id);
  const followed = useRef<FollowedRequest | null>(null);
  const followRequest = useEffectEvent(() => {
    const step = followRequestStep(def.followsWorkplace ? request : undefined, following, followed.current);
    followed.current = step.followed;
    if (step.act === "switch" || step.act === "stay") setWorktree(request?.worktree);
    if (step.act === "drop") takeToolViewOpenRequest(projectId, def.id);
  });
  useEffect(() => {
    followRequest();
  }, [request, following]);
  return (
    <InToolPanelContext.Provider value={true}>
      <ProjectViewHost
        def={def}
        ctx={{
          project,
          place: "toolPanel",
          worktree: worktree ?? null,
          setWorktree: (path) => setWorktree(path ?? undefined),
          stale: false,
          request,
          takeRequest: () => takeToolViewOpenRequest(projectId, def.id),
          frame,
          ...(windowed ? { windowed } : {}),
          ...(visible === false ? { visible } : {}),
        }}
      />
    </InToolPanelContext.Provider>
  );
}

/**
 * 見ているときだけ描く中身の枠（見出しの行の名前と、広げる・閉じるボタン。windowed: 画面だけの別ウィンドウの中・visible: 利用者に見せているか（閉じたツールパネルは false））。
 * 見ていない中身は描かない（裏で取り直し・見張りを続けない。開いていたもの・絞り込みは設定と欄の店に残る）
 */
export function ToolViewBody({ project, def, frame, windowed, visible }: { project: Project; def: ProjectViewDef; frame?: PanelFrame; windowed?: boolean; visible?: boolean }) {
  const maximize = frame?.maximize;
  return (
    // ⌘R で取り直すボタンを探す範囲（kit/refreshKey）
    // data-tool-view は ⌘K から開いたときのピントの先（toolBarViews.ts）
    <div className="tool-view" data-tool-view={def.id} tabIndex={-1} {...refreshScopeProps}>
      <div className="tool-view-head bar">
        {maximize && <MaximizeButton state={maximize} />}
        {frame?.closeButton}
        <strong className="tool-view-title">{def.tip ?? def.label}</strong>
      </div>
      <div className="project-content side-project-view">
        <ToolViewContent key={def.id} project={project} def={def} frame={frame} windowed={windowed} visible={visible} />
      </div>
    </div>
  );
}
