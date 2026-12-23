import "./ProjectSwitcher.css";
import { Check, ChevronDown, ImagePlus, Trash2 } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import { IconToggleItem } from "@/features/projects/ui/ProjectMenu";
import { ProjectEditDialog } from "@/features/projects/ui/settings/ProjectEditDialog";
import { hasUserProjects, isUserProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { sidebarOrder } from "@shared/projects/order";
import { useProjectGroups } from "@/features/projects/ui/groups/store";
import { archivedProjects } from "@/features/projects/ui/projectOrder";
import { useProjectTone } from "@/features/projects/ui/projectColor";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { navigate, type ProjectViewId } from "@/foundation/ui/navigation/router";
import type { Placement } from "@/foundation/ui/lib/floating";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ProjectMark, ProjectMarkedName } from "@/features/projects/ui/ProjectMark";
import { ProjectGroupChip } from "@/features/projects/ui/groups/ProjectGroupChip";
import { useTrashedProjects } from "@/features/trash/ui";
import { openSettings } from "@/features/settings/ui";
import { ALL_PROJECTS_ROUTE } from "@/features/projects/ui/allViews/allViews";

/** 全プロジェクトの画面の名前（サイドバーの項目と同じ） */
const ALL_PROJECTS = "全プロジェクト";

/**
 * 画面の見出しの名前（プロジェクトの画面と全プロジェクトの画面）。プロジェクトの印（ProjectMark）＋ 名前 ＋ プロジェクトの色の薄い地（サイドバー・バッジと同じ出し方。全プロジェクトは灰色）。
 * project がなければ全プロジェクト。押すと全プロジェクト・ほかのプロジェクトを選べ、プロジェクトどうしはいまのタブ（ボード・グループなど）のまま切り替わる
 * （全プロジェクトから選んだときはカンバン）。しまった（アーカイブした）プロジェクトは下の「アーカイブ済み」に分けて出す。
 * プロジェクトの行には名前の右にグループの名前を出す（サイドバーのスライドのカードと同じバッジ）。
 * ゴミ箱に入れたプロジェクトがあれば、いちばん下に設定の「ゴミ箱と整理」（戻す所）への 1 行を出す。プロジェクトがなければ押せない。
 * 右クリックで「アイコンを表示」（名前の前の印を出すか。どのプロジェクトでも同じ 1 つの設定で、名前が切れても隠さない）と「アイコンを変える…」
 */
export function ProjectSwitcher({ project, tab = "board" }: { project?: { id: number; name: string }; tab?: ProjectViewId }) {
  const { projects, projectsById } = useProjects();
  const { layout } = useProjectGroups();
  const menu = useContextMenu();
  const iconMenu = useIconMenu(project === undefined ? undefined : projectsById.get(project.id));
  const trashed = useTrashedProjects(menu.isOpen).data?.length ?? 0;
  const tone = useProjectTone(project?.id ?? 0);
  const className = project ? cx("project-switch", tone.className) : "project-switch all-projects";
  const hue = project ? tone.style : undefined;
  const identity = (
    <>
      {(iconMenu.shown || !project) && <ProjectMark project={project} size="md" />}
      <span className="project-switch-name">{project ? project.name : ALL_PROJECTS}</span>
    </>
  );
  // 共通だけのときも、プロジェクトがないのと同じに押せなくする
  if (!hasUserProjects(projects)) {
    return (
      <>
        <span className={className} style={hue} onContextMenu={iconMenu.open}>
          {identity}
        </span>
        {iconMenu.element}
      </>
    );
  }
  const ordered = sidebarOrder(projects, layout);
  const archived = archivedProjects(projects);
  return (
    <>
      <button
        className={className}
        style={hue}
        title="プロジェクトを切り替える"
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        onClick={menu.toggle}
        onContextMenu={iconMenu.open}
      >
        {identity}
        <ChevronDown size={14} aria-hidden />
      </button>
      {menu.menu && (
        <ProjectSwitchMenu
          at={menu.menu.at}
          projects={ordered}
          archived={archived}
          trashed={trashed}
          currentId={project?.id}
          ignore=".project-switch"
          onPick={(id) => navigate(id === undefined ? ALL_PROJECTS_ROUTE : { name: "project", id, tab: project ? tab : "board" })}
          onClose={menu.close}
        />
      )}
      {iconMenu.element}
    </>
  );
}

function ProjectSwitchMenu({
  at,
  projects,
  archived,
  trashed,
  currentId,
  ignore,
  onPick,
  onClose,
}: {
  at: Placement;
  projects: Project[];
  /** 開くボタンのセレクタ（押したらボタンの側で閉じる） */
  ignore: string;
  /** しまった（アーカイブした）プロジェクト */
  archived: Project[];
  /** ゴミ箱に入れたプロジェクトの数 */
  trashed: number;
  /** いまのプロジェクト（なければ全プロジェクト） */
  currentId?: number;
  /** 選んだプロジェクト（undefined は全プロジェクト） */
  onPick: (id: number | undefined) => void;
  onClose: () => void;
}) {
  /** 1 行（省くと全プロジェクト） */
  const item = (project?: Project) => {
    const id = project?.id;
    return (
      <MenuItem key={id ?? "all"} role="menuitemradio" checked={id === currentId} onSelect={() => id !== currentId && onPick(id)}>
        {project ? (
          <>
            <ProjectMarkedName project={project} nameClassName="project-switch-item" />
            <ProjectGroupChip project={project} className="project-switch-group" />
          </>
        ) : (
          <>
            <ProjectMark />
            <span className="project-switch-item">{ALL_PROJECTS}</span>
          </>
        )}
        {id === currentId && <Check size={14} aria-hidden />}
      </MenuItem>
    );
  };
  return (
    <PopupMenu at={at} className="project-switch-menu" label="プロジェクトを切り替える" ignore={ignore} onClose={onClose}>
      {item()}
      <div className="menu-separator" role="separator" />
      {projects.map((p) => item(p))}
      {archived.length > 0 && (
        <>
          <div className="menu-separator" role="separator" />
          <div className="menu-label">アーカイブ済み</div>
          {archived.map((p) => item(p))}
        </>
      )}
      {trashed > 0 && (
        <>
          <div className="menu-separator" role="separator" />
          <MenuItem onSelect={() => openSettings("trash")}>
            <Trash2 size={14} aria-hidden />
            <span className="project-switch-item">ゴミ箱のプロジェクト {trashed} 件…</span>
          </MenuItem>
        </>
      )}
    </PopupMenu>
  );
}

/**
 * 見出しの名前の右クリックのメニュー（アイコンを表示・アイコンを変える…）。全プロジェクトの画面は印を変えられないので開かない。
 * 「アイコンを変える…」はプロジェクトの編集の基本情報を開く（共通は名前・色と同じく変えられないので出さない）
 */
function useIconMenu(project: Project | undefined) {
  const [shown, setShown] = useSetting(storage.settings.switcherIcon);
  const menu = useContextMenu();
  const [editing, setEditing] = useState(false);
  return {
    shown,
    open: (e: MouseEvent) => {
      if (!project) return;
      menu.open(e);
    },
    element: project && (
      <>
        {menu.menu && (
          <PopupMenu at={menu.menu.at} label={`${project.name} のアイコン`} onClose={menu.close}>
            <IconToggleItem icon={{ shown, toggle: () => setShown(!shown) }} />
            {isUserProject(project) && (
              <MenuItem onSelect={() => setEditing(true)}>
                <ImagePlus size={14} /> アイコンを変える…
              </MenuItem>
            )}
          </PopupMenu>
        )}
        {editing && <ProjectEditDialog project={project} initial="basic" onClose={() => setEditing(false)} />}
      </>
    ),
  };
}
