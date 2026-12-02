import "./railTabs.css";
import "./SideRail.css";
import { AppWindow, GripHorizontal, type LucideIcon } from "lucide-react";
import { useMemo, type ComponentProps, type MouseEvent } from "react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { panelKey, setPanelOpen } from "@/features/panel/ui";
import { allProjectViewGroups, availableProjectViews, projectViewOf, type ProjectViewBadge, type ProjectViewBadgeProps, type ProjectViewDef } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { useProjectTabOrder } from "./useProjectTabOrder";
import { useIsCommonProject } from "@/features/projects/ui/currentProject";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { railGroupsOf } from "./railGroups";
import { showSideView, useSideView, type SideView } from "./sideView";
import { canOpenViewWindow, openViewWindow } from "./viewWindow";
import { useSideWorktree } from "./useSideWorktree";

/**
 * 列の並べ替えの全体のまとまり（右サイドバーに置ける画面。共通でも絞らない）と、列のまとまり（そこからこのプロジェクトで出せる画面だけ）、
 * いつも先頭の画面（ブラウザ = keepAlive。並べ替えない）
 */
function useRailGroups(common: boolean) {
  return useMemo(() => {
    // 列は出せる画面だけ（共通はノート・ゴミ箱）。全体のまとまりは並べ替えを覚えるためのもので、共通でも絞らない
    const side = availableProjectViews("rightSidebar", common);
    const all = allProjectViewGroups().map((g) => ({ ...g, tabs: g.tabs.map(({ tab, def }) => ({ tab, label: def.label, tip: def.tip, icon: def.icon })) }));
    return { all, rail: railGroupsOf<LucideIcon>(all, (tab) => side.some((v) => v.id === tab)), own: side.filter((v) => v.keepAlive) };
  }, [common]);
}

type RailTabProps = { label: string; icon: LucideIcon; active: boolean; closes: boolean; windowable: boolean; badge?: ProjectViewBadge } & Omit<ComponentProps<"button">, "title">;

/** 列のアイコン 1 つ（.tab の見た目。押すとその中身で開く。数があれば名前に添え、アイコンの右上に重ねる。取り直している最中は数の代わりに回る印） */
function RailTab({ label, icon, active, closes, windowable, badge, className, ...rest }: RailTabProps) {
  const named = badge?.label ? `${label}（${badge.label}）` : label;
  const notes = [closes && "押すと右サイドバーを閉じる", windowable && "⌘クリック・右クリックで新しいウィンドウ"].filter(Boolean);
  return (
    <IconButton
      icon={icon}
      iconSize={14}
      role="tab"
      aria-selected={active}
      className={cx("tab side-rail-item", active && "active", className)}
      label={named}
      title={notes.length > 0 ? `${named}（${notes.join("・")}）` : named}
      data-tip-side="left"
      badge={
        badge?.refreshing ? (
          <span className="tab-refreshing" role="status" aria-label="更新中">
            <span className="spinner" aria-hidden />
          </span>
        ) : (
          badge?.node
        )
      }
      {...rest}
    />
  );
}

/** 数のない画面の口（数を読む hook を、口のオブジェクトから毎回同じに呼ぶため。hook を値で選んで呼ぶと React Compiler が外す） */
const NO_BADGE: { useBadge(props: ProjectViewBadgeProps): ProjectViewBadge | undefined } = { useBadge: () => undefined };

/** 列のアイコン（数は画面の表の useBadge。右サイドバーが見ている作業場所のもの。def が変わるときは key を変えて作り直す） */
function BadgedRailTab({ def, projectId, worktree, ...rest }: Omit<RailTabProps, "badge"> & { def: ProjectViewDef | undefined; projectId: number; worktree: string | null }) {
  const source = def?.useBadge ? (def as Required<Pick<ProjectViewDef, "useBadge">>) : NO_BADGE;
  const badge = source.useBadge({ projectId, worktree });
  return <RailTab {...rest} badge={badge} />;
}

/**
 * 右サイドバーの右端のアイコンの列（VS Code のアクティビティバーと同じ形）。
 * ブラウザが先頭で、その下は画面のまとまり（.project-tab-group。2 つ以上のまとまりは薄い地でつなぎ、上のつまみで
 * まとまりごと動かす）。ドラッグで並べ替えられる（共通では一部の画面だけなので、useProjectTabOrder の all で全体の並びに戻して覚える）。
 * 右サイドバーを閉じていても出し、押すとその中身で開く。開いている中身のアイコンをもう一度押すと閉じる。
 * 右サイドバーを別ウィンドウへ移している間（held）は、押すとそのウィンドウの中身を切り替えて前に出す（別ウィンドウで開くのは右上の右サイドバーのボタンの ▾）。
 * 右クリック・⌘クリックは、その画面だけを新しいウィンドウで開く（viewWindow.ts。リンクの ⌘クリックと同じく、新しく開く）。
 * inWindow: 右サイドバーの別ウィンドウの中の列（切り替えるだけで、閉じない）
 */
export function SideRail({ projectId, open, held = false, inWindow = false }: { projectId: number; open: boolean; held?: boolean; inWindow?: boolean }) {
  const groups = useRailGroups(useIsCommonProject(projectId));
  const order = useProjectTabOrder(groups.rail, true, groups.all);
  const view = useSideView(projectId);
  const project = useProjects().projectsById.get(projectId);
  // 数（変更のあるファイルの数）は、右サイドバーのコードの画面が見ている作業場所のもの
  const [sideWorktree] = useSideWorktree(projectId);
  // 右クリックのメニュー（新しいウィンドウで開く。値は画面の名前）
  const menu = useContextMenu<SideView>();
  const shown = open || held || inWindow;
  const pick = (next: SideView) => {
    if (inWindow) return showSideView(projectId, next);
    if (!held && open && view === next) return setPanelOpen(panelKey("side", projectId), false);
    showSideView(projectId, next);
  };
  // 画面だけの新しいウィンドウ（右クリック・⌘クリック。画面ごとに 1 つで、もう開いていれば前に出す。ブラウザは除く）
  const windowDef = (v: SideView) => {
    const def = canPopout() ? projectViewOf(v) : undefined;
    return def && canOpenViewWindow(def) ? def : undefined;
  };
  const openWindow = (v: SideView) => {
    const def = windowDef(v);
    if (def && project) openViewWindow(project, def);
  };
  const tabState = (v: SideView) => {
    const active = shown && view === v;
    const windowable = windowDef(v) !== undefined;
    return {
      active,
      closes: active && !held && !inWindow,
      windowable,
      onClick: (e: MouseEvent) => (e.metaKey && windowable ? openWindow(v) : pick(v)),
      onContextMenu: windowable ? (e: MouseEvent) => menu.open(e, v) : undefined,
    };
  };
  return (
    <nav className={cx("side-rail", inWindow && "in-window")} aria-label="右サイドバーの中身">
      <div className="side-rail-items project-side-tabs" role="tablist" aria-orientation="vertical">
        {/* 右サイドバーだけの中身（ブラウザ）は、並べ替えずにいつも先頭 */}
        {groups.own.map((v) => (
          <div key={v.id} className="project-tab-group" aria-label={v.label}>
            <RailTab label={v.label} icon={v.icon} {...tabState(v.id)} />
          </div>
        ))}
        {order.groups.map((group) => (
          <div key={group.key} className={cx("project-tab-group", group.tabs.length > 1 && "boxed")} {...order.groupAttrs(group)} aria-label={group.label} {...order.groupProps(group)}>
            {group.tabs.length > 1 && (
              <span className="project-tab-group-handle side-rail-handle" title={`ドラッグで「${group.label}」のまとまりごと動かす`} {...order.groupHandleProps(group)}>
                <GripHorizontal size={12} aria-hidden />
              </span>
            )}
            {group.tabs.map((t) => (
              <BadgedRailTab
                key={t.tab}
                def={projectViewOf(t.tab)}
                projectId={projectId}
                worktree={sideWorktree ?? null}
                label={t.label}
                icon={t.icon}
                {...order.tabAttrs(t.tab)}
                {...tabState(t.tab)}
                {...order.tabProps(group, t.tab)}
              />
            ))}
          </div>
        ))}
      </div>
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="右サイドバーの画面" onClose={menu.close}>
          <MenuItem title="この画面だけを新しいウィンドウで開く（画面ごとに 1 つ。もう開いていれば前に出す）" onSelect={() => openWindow(menu.menu?.value ?? view)}>
            <AppWindow size={14} /> 新しいウィンドウで開く
          </MenuItem>
        </PopupMenu>
      )}
    </nav>
  );
}
