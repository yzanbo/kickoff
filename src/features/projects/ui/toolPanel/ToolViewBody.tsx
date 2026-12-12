import "@/features/projects/ui/projectContent.css";
import "./ToolViewBody.css";
import { useEffect, useEffectEvent } from "react";
import { refreshScopeProps } from "@/foundation/ui/kit/refreshKey";
import { MaximizeButton, type PanelFrame } from "@/features/panel/ui";
import type { Project } from "@shared/projects/types";
import type { ProjectViewDef } from "@/features/projects/ui/projectViews";
import { ProjectViewHost } from "@/features/projects/ui/ProjectViewHost";
import { takeToolViewOpenRequest, useToolViewOpenRequest } from "./toolViewOpenRequests";
import { requestWorktree } from "./toolViewRequest";
import { useToolPanelWorktree } from "./useToolPanelWorktree";
import { projectViewSurface, useLeaveGuard } from "@/features/projects/ui/viewLeave";

/**
 * ツールパネルの中身 1 つ（画面の表の画面をそのまま描く。ProjectViewHost）。
 * 作業場所に付く画面（ファイル・検索・変更・履歴・DB）は、真ん中に開いているチャットの作業場所に付いていく（useToolPanelWorktree）。開いたファイルのタブは作業場所ごとに覚える。
 * ノート・ファイルのタブの欄は、ツールパネルだけの範囲（画面の部品が place から決める）。
 * ほかから開くよう頼まれた 1 件（ファイル・ノート・履歴のコミット・新しいノートを作る頼みと、上の機能が足した種類。toolViewOpenRequests）は 1 回だけ渡す。
 * 作業場所に付く画面は、頼みのものがある作業場所へ先に切り替えてから渡す（ほかの作業場所のものを、いまの作業場所で開かない）
 */
export function ToolViewContent({ project, def, frame, windowed, visible }: { project: Project; def: ProjectViewDef; frame?: PanelFrame; windowed?: boolean; visible?: boolean }) {
  const projectId = project.id;
  const [following, setWorktree] = useToolPanelWorktree(projectId);
  // 作業場所を替える前に（中の切り替え・真ん中のチャットに付いていくとき）、中の書きかけ（DB の表の変更など）を聞く（やめたら元の作業場所のまま）
  const worktree = useLeaveGuard(following, () => projectViewSurface({ place: "toolPanel", projectId, view: def.id }), setWorktree, "作業場所を切り替えます。");
  const pending = useToolViewOpenRequest(projectId, def.id);
  const wanted = pending && requestWorktree(pending);
  const request = pending && (!def.followsWorkplace || wanted === worktree) ? pending : undefined;
  const followRequest = useEffectEvent(() => {
    if (!pending || !def.followsWorkplace) return;
    if (wanted !== worktree) return setWorktree(wanted);
    // 中身の部品（子）が受け取ったあとに流れるので、ここで片付ける（受けない種類の頼みも残さない）
    takeToolViewOpenRequest(projectId, def.id);
  });
  useEffect(() => {
    followRequest();
  }, [pending, worktree]);
  return (
    <ProjectViewHost
      def={def}
      ctx={{
        project,
        place: "toolPanel",
        worktree: worktree ?? null,
        setWorktree: (path) => setWorktree(path ?? undefined),
        stale: false,
        openFile: request?.kind === "file" ? request.file : undefined,
        openCommit: request?.kind === "commit" ? request.commit : undefined,
        openNote: request?.kind === "note" ? { projectId: request.projectId, area: request.area, path: request.path, ...(request.line ? { line: request.line } : {}) } : undefined,
        ...(request?.kind === "newNote" ? { newNote: true } : {}),
        request,
        takeRequest: () => takeToolViewOpenRequest(projectId, def.id),
        frame,
        ...(windowed ? { windowed } : {}),
        ...(visible === false ? { visible } : {}),
      }}
    />
  );
}

/**
 * 見ているときだけ描く中身の枠（見出しの行の名前と、横幅いっぱいの切り替え。windowed: 画面だけの別ウィンドウの中・visible: 利用者に見せているか（閉じたツールパネルは false））。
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
        <strong className="tool-view-title">{def.tip ?? def.label}</strong>
      </div>
      <div className="project-content side-project-view">
        <ToolViewContent key={def.id} project={project} def={def} frame={frame} windowed={windowed} visible={visible} />
      </div>
    </div>
  );
}
