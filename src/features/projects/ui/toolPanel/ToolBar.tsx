import "./ToolBar.css";
import "./ToolBarPlacement.css";
import { AppWindow, GripHorizontal, GripVertical, type LucideIcon } from "lucide-react";
import { useMemo, type ComponentProps, type MouseEvent } from "react";
import { useCommandHandler } from "@/foundation/ui/commands";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { MenuSeparator } from "@/foundation/ui/kit/menuParts";
import { cx } from "@/foundation/ui/lib/cx";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import { canPopOut, closeTab, focusedPane, panelKey, popOutTab, setPanelOpen, usePanelState } from "@/features/panel/ui";
import { toolBarOrderGroups, availableProjectViews, projectViewOf, type ProjectViewBadge, type ProjectViewBadgeProps, type ProjectViewDef } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { useToolBarOrder } from "./useToolBarOrder";
import { useIsCommonProject } from "@/features/projects/ui/currentProject";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { toolBarGroupsOf } from "./toolBarGroups";
import { showToolView, useToolView, type ToolView } from "./toolView";
import { canOpenViewWindow, openViewWindow } from "./viewWindow";
import { useToolPanelWorktree } from "./useToolPanelWorktree";
import { ToolPanelPositionMenu } from "./ToolPanelPositionMenu";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";
import { toolBarFlow } from "./toolPanelLayoutModel";
import { toolViewKeys, toolViewNth } from "./toolViewKeys";
import { flatTabOrder } from "./toolBarOrder";
import { useToolViewKeys, type ToolViewKeys } from "./useToolViewKeys";

/**
 * ツールバーの並べ替えの全体のまとまり（ツールパネルに置ける画面。共通でも絞らない）と、ツールバーのまとまり（そこからこのプロジェクトで出せる画面だけ）、
 * いつも先頭の画面（ブラウザ = keepAlive。並べ替えない）
 */
function useToolBarGroups(common: boolean) {
  return useMemo(() => {
    // ツールバーは出せる画面だけ（共通はノート・ゴミ箱）。全体のまとまりは並べ替えを覚えるためのもので、共通でも絞らない
    const placeable = availableProjectViews("toolPanel", common);
    const all = toolBarOrderGroups().map((g) => ({ ...g, tabs: g.tabs.map(({ tab, def }) => ({ tab, label: def.label, tip: def.tip, icon: def.icon })) }));
    return { all, toolBar: toolBarGroupsOf<LucideIcon>(all, (tab) => placeable.some((v) => v.id === tab)), own: placeable.filter((v) => v.keepAlive) };
  }, [common]);
}

/** 新しいウィンドウで開けるか（view = その画面だけのウィンドウ / tab = いま見ているブラウザのタブをブラウザの別ウィンドウへ / null = 開けない） */
type Windowable = "view" | "tab" | null;

type ToolBarTabProps = {
  label: string;
  icon: LucideIcon;
  active: boolean;
  closes: boolean;
  windowable: Windowable;
  tipSide: TipSide;
  /** 押したのと同じに動くキー（説明と読み上げに添える。⌘1〜⌘9・付けたキー・開くだけのほかの操作のキー） */
  keys: ToolViewKeys;
  badge?: ProjectViewBadge;
} & Omit<ComponentProps<"button">, "title">;

/** 乗せたときの説明を出す側（左右に置けばチャットパネルの側。上下は HoverTip の既定 = 上、入らなければ下） */
type TipSide = "left" | "right" | undefined;
const TIP_SIDES: Record<ToolPanelPosition, TipSide> = { right: "left", left: "right", top: undefined, bottom: undefined };

/** 乗せたときの説明に添える、新しいウィンドウの開き方 */
const WINDOW_NOTES: Record<NonNullable<Windowable>, string> = {
  view: "⌘クリック・右クリックで新しいウィンドウ",
  tab: "⌘クリック・右クリックで、いま見ているタブを新しいウィンドウへ",
};

/** ツールバーのアイコン 1 つ（押すとその中身で開く。数があれば名前に添え、アイコンの角（ToolBar.css。置く辺で変える）に重ねる。取り直している最中は数の代わりに回る印） */
function ToolBarTab({ label, icon, active, closes, windowable, tipSide, keys, badge, className, ...rest }: ToolBarTabProps) {
  const named = badge?.label ? `${label}（${badge.label}）` : label;
  const notes = [closes && "押すとツールパネルを閉じる", windowable && WINDOW_NOTES[windowable]].filter(Boolean);
  return (
    <IconButton
      icon={icon}
      iconSize={14}
      role="tab"
      aria-selected={active}
      className={cx("tool-bar-item", active && "active", className)}
      label={named}
      title={notes.length > 0 ? `${named}（${notes.join("・")}）` : named}
      data-tip-side={tipSide}
      keys={keys.label ?? undefined}
      aria-keyshortcuts={keys.aria ?? undefined}
      badge={
        badge?.refreshing ? (
          <span className="tool-bar-refreshing" role="status" aria-label="更新中">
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

/** 右クリックのメニューの「新しいウィンドウで開く」（開けない画面では出さない。後ろに区切りの線） */
function WindowMenuItem({ way, onSelect }: { way: Windowable; onSelect: () => void }) {
  if (way === null) return null;
  return (
    <>
      {way === "tab" ? (
        <MenuItem title="いま見ているブラウザのタブを、ブラウザの別ウィンドウへ移す（ページ・ログインはそのまま）" onSelect={onSelect}>
          <AppWindow size={14} /> いま見ているタブを新しいウィンドウで開く
        </MenuItem>
      ) : (
        <MenuItem title="この画面だけを新しいウィンドウで開く（画面ごとに 1 つ。もう開いていれば前に出す）" onSelect={onSelect}>
          <AppWindow size={14} /> 新しいウィンドウで開く
        </MenuItem>
      )}
      <MenuSeparator />
    </>
  );
}

/** 数のない画面の既定（数を読む hook を、このオブジェクトから毎回同じに呼ぶため。hook を値で選んで呼ぶと React Compiler が外す） */
const NO_BADGE: { useBadge(props: ProjectViewBadgeProps): ProjectViewBadge | undefined } = { useBadge: () => undefined };

/** ツールバーのアイコン（数は画面の表の useBadge。ツールパネルが見ている作業場所のもの。def が変わるときは key を変えて作り直す） */
function BadgedToolBarTab({ def, projectId, worktree, ...rest }: Omit<ToolBarTabProps, "badge"> & { def: ProjectViewDef | undefined; projectId: number; worktree: string | null }) {
  const source = def?.useBadge ? (def as Required<Pick<ProjectViewDef, "useBadge">>) : NO_BADGE;
  const badge = source.useBadge({ projectId, worktree });
  return <ToolBarTab {...rest} badge={badge} />;
}

/**
 * ツールバー（VS Code のアクティビティバーと同じ形）。ツールパネルと同じ辺（position）に置き、左右なら縦、上下なら横（左から）に並べる。
 * ブラウザが先頭で、その後ろは画面のまとまり（.tool-bar-group。2 つ以上のまとまりは薄い地でつなぎ、先頭のつまみで
 * まとまりごと動かす）。ドラッグで並べ替えられる（共通では一部の画面だけなので、useToolBarOrder の all で全体の並びに戻して覚える）。
 * ツールパネルを閉じていても出し、押すとその中身で開く。開いている中身のアイコンをもう一度押すと閉じる。
 * ツールパネルを別ウィンドウへ移している間（held）は、押すとそのウィンドウの中身を切り替えて前に出す。右上のツールパネルのボタンの既定の動きが
 * 「別ウィンドウで開く」なら、どのアイコンもツールパネルの別ウィンドウにその中身で開く（ボタンと同じ動きにそろえる）。
 * ⌘クリックと右クリックのメニューは、その画面だけを新しいウィンドウで開く（viewWindow.ts。リンクの ⌘クリックと同じく、新しく開く）。
 * 右クリックのメニューには、アイコンの上でも空きでも、ツールパネルの位置の選び直しを入れる。
 * inWindow: ツールパネルの別ウィンドウの中のツールバー（切り替えるだけで、閉じない）
 */
export function ToolBar({ projectId, position, open, held = false, inWindow = false }: { projectId: number; position: ToolPanelPosition; open: boolean; held?: boolean; inWindow?: boolean }) {
  const common = useIsCommonProject(projectId);
  const groups = useToolBarGroups(common);
  const flow = toolBarFlow(position);
  const orientation = flow === "y" ? "vertical" : "horizontal";
  const order = useToolBarOrder(flow, groups.toolBar, groups.all);
  const tipSide = TIP_SIDES[position];
  // まとまりのつまみ（⋮⋮）は並ぶ向きに沿って寝かせる（縦に並べば横向き、横に並べば縦向き）
  const Grip = flow === "y" ? GripHorizontal : GripVertical;
  const view = useToolView(projectId);
  const project = useProjects().projectsById.get(projectId);
  // 数（変更のあるファイルの数）は、ツールパネルのコードの画面が見ている作業場所のもの
  const [toolPanelWorktree] = useToolPanelWorktree(projectId);
  // 右クリックのメニュー（値は新しいウィンドウで開ける画面の名前。空き・開けない画面の上は null で、位置の選び直しだけ）
  const menu = useContextMenu<ToolView | null>();
  const shown = open || held || inWindow;
  // 右上のツールパネルのボタンの既定の動き（別ウィンドウを開けない画面（ブラウザで開いたもの）では欄で開く）
  const [buttonAction] = useSetting(storage.settings.sideButtonAction);
  const opensWindow = !inWindow && buttonAction === "window" && canPopout();
  // 開いている中身のアイコンをもう一度押すと閉じるか（メインのウィンドウの欄に開いているときだけ）
  const closesOnRepeat = !held && !inWindow && !opensWindow;
  const pick = (next: ToolView) => {
    if (closesOnRepeat && open && view === next) return setPanelOpen(panelKey("side", projectId), false);
    showToolView(projectId, next, { toWindow: opensWindow });
  };
  // ツールパネルで「〜」を開く・閉じるキー（toolViewKeys.ts）は、ボタンを押したのと同じ（このプロジェクトで出せない画面は受けない）
  useCommandHandler(toolViewKeys, (next: ToolView) => {
    if (!availableProjectViews("toolPanel", common).some((v) => v.id === next)) return false;
    pick(next);
  });
  // ⌘1〜⌘9 は描く並びの n 番目（いつも先頭の画面、その後ろは並べ替えた並び。⌘K の画面の行も同じ決まり toolBarViewOrder で数える）
  const viewOrder = [...groups.own.map((v) => v.id), ...flatTabOrder(order.groups)];
  useCommandHandler(toolViewNth, (at: number) => {
    const next = viewOrder[at];
    if (next === undefined) return false;
    pick(next);
  });
  const keysOf = useToolViewKeys();
  // ブラウザのタブはツールパネルの欄（side）に 1 つしか置けないので、画面だけのウィンドウは作らず、いま見ているタブをブラウザの別ウィンドウへ移す
  // （タブの右クリックの「別ウィンドウで開く」と同じ）。欄を別ウィンドウへ移している間は、このウィンドウの欄の状態が古いので移さない
  const sideKey = panelKey("side", projectId);
  const sidePanel = usePanelState(sideKey);
  const shownBrowserTab = held ? null : focusedPane(sidePanel.layout).active;
  const canPopBrowserTab = shownBrowserTab !== null && canPopOut(sidePanel.tabs.find((t) => t.key === shownBrowserTab), sideKey);
  // 新しいウィンドウ（右クリック・⌘クリック）: ブラウザはいま見ているタブ、ほかは画面だけのウィンドウ（画面ごとに 1 つで、もう開いていれば前に出す）
  const windowableOf = (v: ToolView): Windowable => {
    const def = canPopout() ? projectViewOf(v) : undefined;
    if (!def) return null;
    if (!canOpenViewWindow(def)) return canPopBrowserTab ? "tab" : null;
    return "view";
  };
  const openWindow = (v: ToolView) => {
    const way = windowableOf(v);
    const def = projectViewOf(v);
    if (way === "tab" && shownBrowserTab !== null) popOutTab({ key: sideKey, closeTab: (key, opts) => closeTab(sideKey, key, opts) }, shownBrowserTab);
    else if (way === "view" && def && project) openViewWindow(project, def);
  };
  const tabState = (v: ToolView) => {
    const active = shown && view === v;
    const closes = active && closesOnRepeat;
    const windowable = windowableOf(v);
    return {
      active,
      closes,
      windowable,
      tipSide,
      // 開く・閉じるのキー（⌘1〜⌘9 と toolViewKeys.ts）。開くときは、この画面を開くほかの操作のキー（検索の ⇧⌘F）も
      keys: keysOf(v, viewOrder.indexOf(v), closes),
      onClick: (e: MouseEvent) => (e.metaKey && windowable ? openWindow(v) : pick(v)),
      // 開けない画面の上は、ツールバーの空きと同じメニュー（nav が受ける）
      onContextMenu: windowable
        ? (e: MouseEvent) => {
            e.stopPropagation();
            menu.open(e, v);
          }
        : undefined,
    };
  };
  return (
    <nav
      className={cx("tool-bar", inWindow && "in-window")}
      data-position={position}
      data-orientation={orientation}
      aria-label="ツールパネルの中身"
      onContextMenu={(e) => menu.open(e, null)}
    >
      {/* 信号機ボタン・右上の開閉と同じ行だけをウィンドウのドラッグ領域にする（ほかはドラッグ領域にしない。macOS ではドラッグ領域の右クリックがページに届かず、空きのメニューが開かないため） */}
      <div className="panel-window-titlebar tool-bar-titlebar" aria-hidden />
      <div className="tool-bar-items" role="tablist" aria-orientation={orientation}>
        {/* ツールパネルだけの中身（ブラウザ）は、並べ替えずにいつも先頭 */}
        {groups.own.map((v) => (
          <div key={v.id} className="tool-bar-group" aria-label={v.label}>
            <ToolBarTab label={v.label} icon={v.icon} {...tabState(v.id)} />
          </div>
        ))}
        {order.groups.map((group) => (
          <div key={group.key} className={cx("tool-bar-group", group.tabs.length > 1 && "boxed")} {...order.groupAttrs(group)} aria-label={group.label} {...order.groupProps(group)}>
            {group.tabs.length > 1 && (
              <span className="tool-bar-handle" title={`ドラッグで「${group.label}」のまとまりごと動かす`} {...order.groupHandleProps(group)}>
                <Grip size={12} aria-hidden />
              </span>
            )}
            {group.tabs.map((t) => (
              <BadgedToolBarTab
                key={t.tab}
                def={projectViewOf(t.tab)}
                projectId={projectId}
                worktree={toolPanelWorktree ?? null}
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
        <PopupMenu at={menu.menu.at} label="ツールバー" onClose={menu.close}>
          {menu.menu.value !== null && <WindowMenuItem way={windowableOf(menu.menu.value)} onSelect={() => menu.menu?.value && openWindow(menu.menu.value)} />}
          <ToolPanelPositionMenu inWindow={inWindow} />
        </PopupMenu>
      )}
    </nav>
  );
}
