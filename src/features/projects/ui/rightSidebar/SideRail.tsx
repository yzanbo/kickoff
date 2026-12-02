import "@/features/projects/ui/page/tabStrip.css";
import "./SideRail.css";
import { AppWindow, GripHorizontal, type LucideIcon } from "lucide-react";
import { useMemo, type ComponentProps, type MouseEvent } from "react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { panelKey, setPanelOpen } from "@/features/panel/ui";
import { allProjectViewGroups, availableProjectViews, projectViewOf } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { useProjectTabOrder } from "@/features/projects/ui/page/useProjectTabOrder";
import { useIsCommonProject } from "@/features/projects/ui/currentProject";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { railGroupsOf } from "./railGroups";
import { showSideView, useSideView, type SideView } from "./sideView";
import { canOpenViewWindow, openViewWindow } from "./viewWindow";

/**
 * プロジェクトのタブのまとまり（真ん中に置ける画面の表。並べ替えの全体）と、列のまとまり（そこから右サイドバーに置けないボード・チャットを除いたもの）、
 * 右サイドバーだけの画面（ブラウザ。並べ替えずにいつも先頭）
 */
function useRailGroups(common: boolean) {
  return useMemo(() => {
    // 列は出せる画面だけ（共通はノート・ゴミ箱）。全体のまとまりは並べ替えを覚えるためのもので、共通でも絞らない
    const side = availableProjectViews("rightSidebar", common);
    const all = allProjectViewGroups().map((g) => ({ ...g, tabs: g.tabs.map(({ tab, def }) => ({ tab, label: def.label, tip: def.tip, icon: def.icon })) }));
    return { all, rail: railGroupsOf<LucideIcon>(all, (tab) => side.some((v) => v.id === tab)), own: side.filter((v) => !v.places.includes("center")) };
  }, [common]);
}

/** 列のアイコン 1 つ（プロジェクトの縦のタブと同じ .tab の見た目。押すとその中身で開く） */
function RailTab({
  label,
  icon,
  active,
  closes,
  windowable,
  className,
  ...rest
}: { label: string; icon: LucideIcon; active: boolean; closes: boolean; windowable: boolean } & Omit<ComponentProps<"button">, "title">) {
  const notes = [closes && "押すと右サイドバーを閉じる", windowable && "⇧クリック・右クリックで新しいウィンドウ"].filter(Boolean);
  return (
    <IconButton
      icon={icon}
      iconSize={14}
      role="tab"
      aria-selected={active}
      className={cx("tab side-rail-item", active && "active", className)}
      label={label}
      title={notes.length > 0 ? `${label}（${notes.join("・")}）` : label}
      data-tip-side="left"
      {...rest}
    />
  );
}

/**
 * 右サイドバーの右端のアイコンの列（VS Code のアクティビティバーと同じ形）。
 * ブラウザが先頭で、その下はプロジェクトの縦のタブと同じまとまり・同じ見た目（.project-tab-group。2 つ以上のまとまりは薄い地でつなぎ、上のつまみで
 * まとまりごと動かす）。ドラッグで並べ替えられ、並びはプロジェクトのタブと共通（useProjectTabOrder の all で全体の並びに戻して覚える）。
 * 右サイドバーを閉じていても出し、押すとその中身で開く。開いている中身のアイコンをもう一度押すと閉じる。
 * 右サイドバーを別ウィンドウへ移している間（held）は、押すとそのウィンドウの中身を切り替えて前に出す（別ウィンドウで開くのは右上の右サイドバーのボタンの ▾）。
 * 右クリック・⇧クリックは、その画面だけを新しいウィンドウで開く（viewWindow.ts）。
 * inWindow: 右サイドバーの別ウィンドウの中の列（切り替えるだけで、閉じない）
 */
export function SideRail({ projectId, open, held = false, inWindow = false }: { projectId: number; open: boolean; held?: boolean; inWindow?: boolean }) {
  const groups = useRailGroups(useIsCommonProject(projectId));
  const order = useProjectTabOrder(groups.rail, true, groups.all);
  const view = useSideView(projectId);
  const project = useProjects().projectsById.get(projectId);
  // 右クリックのメニュー（新しいウィンドウで開く。値は画面の名前）
  const menu = useContextMenu<SideView>();
  const shown = open || held || inWindow;
  const pick = (next: SideView) => {
    if (inWindow) return showSideView(projectId, next);
    if (!held && open && view === next) return setPanelOpen(panelKey("side", projectId), false);
    showSideView(projectId, next);
  };
  // 画面だけの新しいウィンドウ（右クリック・⇧クリック。画面ごとに 1 つで、もう開いていれば前に出す。ブラウザは除く）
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
      onClick: (e: MouseEvent) => (e.shiftKey && windowable ? openWindow(v) : pick(v)),
      onContextMenu: windowable ? (e: MouseEvent) => menu.open(e, v) : undefined,
    };
  };
  return (
    <nav className={cx("side-rail", inWindow && "in-window")} aria-label="右サイドバーの中身">
      <div className="side-rail-items tabs project-side-tabs" role="tablist" aria-orientation="vertical">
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
              <RailTab key={t.tab} label={t.label} icon={t.icon} {...order.tabAttrs(t.tab)} {...tabState(t.tab)} {...order.tabProps(group, t.tab)} />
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
