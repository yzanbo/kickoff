import "@/features/projects/ui/projectContent.css";
import "./ToolViewBody.css";
import { useEffect, useEffectEvent } from "react";
import { refreshScopeProps } from "@/foundation/ui/kit/refreshKey";
import { MaximizeButton, type PanelFrame } from "@/features/panel/ui";
import type { Project } from "@shared/projects/types";
import type { ProjectViewDef } from "@/features/projects/ui/projectViews";
import { ProjectViewHost } from "@/features/projects/ui/ProjectViewHost";
import { takeToolViewOpenRequest, useToolViewOpenRequest } from "./toolViewOpenRequests";
import { useToolPanelWorktree } from "./useToolPanelWorktree";
import { projectViewSurface, useLeaveGuard } from "@/features/projects/ui/viewLeave";

/**
 * ツールパネルの中身 1 つ（画面の表の画面をそのまま描く。ProjectViewHost）。
 * 作業場所に付く画面（ファイル・検索・変更・履歴・DB）は、真ん中に開いているチャットの作業場所に付いていく（useToolPanelWorktree）。開いたファイルのタブは作業場所ごとに覚える。
 * ノート・ファイルのタブの欄は、ツールパネルだけの範囲（画面の部品が place から決める）。
 * ほかから開くよう頼まれたファイル・ノート・履歴のコミットと、新しいノートを作る頼み（toolViewOpenRequests）は 1 回だけ渡す
 */
export function ToolViewContent({ project, def, frame, windowed }: { project: Project; def: ProjectViewDef; frame?: PanelFrame; windowed?: boolean }) {
  const projectId = project.id;
  const [following, setWorktree] = useToolPanelWorktree(projectId);
  // 作業場所を替える前に（中の切り替え・真ん中のチャットに付いていくとき）、中の書きかけ（DB の表の変更など）を聞く（やめたら元の作業場所のまま）
  const worktree = useLeaveGuard(following, () => projectViewSurface({ place: "toolPanel", projectId, view: def.id }), setWorktree, "作業場所を切り替えます。");
  const note = useToolViewOpenRequest(projectId, "note");
  const newNote = useToolViewOpenRequest(projectId, "newNote") !== undefined;
  // ほかから開くよう頼まれたファイル・履歴のコミット（別の作業場所のものなら、先にその作業場所へ切り替える）
  const openFile = useToolViewOpenRequest(projectId, "file")?.file;
  const openCommit = useToolViewOpenRequest(projectId, "commit")?.commit;
  const requested = openFile ?? openCommit;
  const followRequest = useEffectEvent(() => {
    if (!requested || !def.followsWorkplace) return;
    if (requested.worktree !== worktree) return setWorktree(requested.worktree);
    // 中身の部品（子）が受け取ったあとに流れるので、ここで片付ける
    takeToolViewOpenRequest(projectId);
  });
  useEffect(() => {
    followRequest();
  }, [requested, worktree]);
  return (
    <ProjectViewHost
      def={def}
      ctx={{
        project,
        place: "toolPanel",
        worktree: worktree ?? null,
        setWorktree: (path) => setWorktree(path ?? undefined),
        stale: false,
        openFile,
        openCommit,
        openNote: note && { projectId: note.projectId, area: note.area, path: note.path, ...(note.line ? { line: note.line } : {}) },
        ...(newNote ? { newNote } : {}),
        takeRequest: () => takeToolViewOpenRequest(projectId),
        frame,
        ...(windowed ? { windowed } : {}),
      }}
    />
  );
}

/** 見ているときだけ描く中身の枠（見出しの行の名前と、横幅いっぱいの切り替え。windowed: 画面だけの別ウィンドウの中）。見ていない中身は描かない（裏で取り直し・見張りを続けない。開いていたもの・絞り込みは設定と欄の店に残る） */
export function ToolViewBody({ project, def, frame, windowed }: { project: Project; def: ProjectViewDef; frame?: PanelFrame; windowed?: boolean }) {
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
        <ToolViewContent key={def.id} project={project} def={def} frame={frame} windowed={windowed} />
      </div>
    </div>
  );
}
