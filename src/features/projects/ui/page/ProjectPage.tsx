import "@/features/projects/ui/projectContent.css";
import "./ProjectPage.css";
import { useState } from "react";
import { hasUserProjects } from "@shared/projects/kinds";
import { ProjectEditDialog } from "@/features/projects/ui/settings/ProjectEditDialog";
import { ProjectHeader } from "./ProjectHeader";
import { useProjectData } from "./useProjectData";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { MissingProject, NoProjectsWelcome } from "@/features/projects/ui/ProjectsEmpty";
import type { ProjectViewId, ReopenRoute } from "@/foundation/ui/navigation/router";
import { resolveProjectView } from "@/features/projects/ui/projectViews";
import { useIsCommonProject } from "@/features/projects/ui/currentProject";
import { ProjectViewHost } from "@/features/projects/ui/ProjectViewHost";
import { fieldScopeProps } from "@/foundation/ui/lib/fieldMemory";
import { WindowHeaderContent } from "@/foundation/ui/shell/WindowHeaderContent";
import { useOpenedHere } from "@/features/palette/ui";
import { projectRecentRef } from "@/features/projects/ui/recentRefs";

interface ProjectPageProps {
  id: number;
  tab: ProjectViewId;
  /** チャットタブで開くチャット・新しいチャット（サイドバー・検索などから開いたとき） */
  focus?: ReopenRoute;
}

/**
 * プロジェクト画面: 見出しと、真ん中のボード（カンバン）かチャット（見出しの歯車の右で切り替える）。
 * ほかの画面（ファイル・検索・変更・履歴・ノート・DB など）はツールパネルで開く
 */
export function ProjectPage(props: ProjectPageProps) {
  // 一覧が届いたのに見つからないプロジェクト（消した・URL の番号が違う）は、前の画面を出さずに案内だけを出す
  // （中身の部品を出さないので、そのプロジェクトのグループ・Git の状態を読みに行かない）。プロジェクトが 1 つもなければ始め方の案内
  const { missing, projects } = useProjects();
  if (missing(props.id))
    return <div className="page page-wide">{!hasUserProjects(projects) ? <NoProjectsWelcome /> : <MissingProject id={props.id} />}</div>;
  return <ProjectPageBody {...props} />;
}

function ProjectPageBody({ id, tab: routeTab, focus }: ProjectPageProps) {
  const { data: shown, error } = useProjectData(id);
  // 真ん中に置けない画面・知らない画面の名前の URL はボード
  const common = useIsCommonProject(id);
  const tab: ProjectViewId = resolveProjectView(routeTab, common)?.id ?? "board";
  const view = resolveProjectView(tab, common);
  // ボードを見せている間は ⌘K の最近開いたものに覚える（チャットはチャットの画面が覚える）
  useOpenedHere(tab === "board" ? projectRecentRef(id) : null);
  const [editing, setEditing] = useState(false);
  if (error && !shown) return <div className="page error">{error}</div>;
  if (!shown) return <div className="page muted">読み込み中…</div>;
  const { project } = shown;
  // 別のプロジェクトを読み込んでいる途中（前の画面を薄くして出しておく）
  const stale = project.id !== id;

  return (
    <div className={`page page-wide page-board ${stale ? "is-stale" : ""}`}>
      <ProjectHeader data={shown} tab={tab} onEdit={() => setEditing(true)} />
      <div className="project-main">
        {/* 書く欄の画面の境目（タブ・サイドバーを押して離れたら、戻ったときに欄のピントとキャレットを戻す。useFieldMemory） */}
        <div className="project-content" {...fieldScopeProps}>
          {view && <ProjectViewHost def={view} ctx={{ project, place: "center", worktree: null, setWorktree: noWorktree, stale, focus }} />}
        </div>
      </div>
      {/* 最大表示で元の画面が隠れていても、見出しから開いた設定は操作できる位置へ出す */}
      {editing && <WindowHeaderContent><ProjectEditDialog project={project} onClose={() => setEditing(false)} /></WindowHeaderContent>}
    </div>
  );
}

/** 真ん中の画面（ボード・チャット）は作業場所に付かないので、作業場所は持たない */
const noWorktree = (): void => {};
