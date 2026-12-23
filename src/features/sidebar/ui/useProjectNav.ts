import { useLayoutEffect } from "react";
import type { Chat } from "@shared/chat/types";
import { hasUserProjects, isCommonProject } from "@shared/projects/kinds";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { useProjectDrag, useProjectGroups, useProjects, useProjectMenu, useSlotReorder } from "@/features/projects/ui";
import { showProjectScreen, useProjectScreens } from "./projectScreen";
import { useProjectList } from "./useProjectList";
import { useProjectFolds } from "./useProjectFolds";
import { useGroupFolds, useOpenGroupOnVisit } from "./useGroupFolds";
import { useProjectMoves } from "./useProjectMoves";
import { useShownProject } from "./useShownProject";
import { navLayout } from "./navLayoutModel";
import { navSections, openPageIds } from "./navSectionsModel";
import { NO_FRAME, sidebarFrame } from "./sidebarFrameModel";
import { frameCell } from "./sidebarStores";
import { VIEW_SETTINGS } from "./viewSettings";

/**
 * サイドバーのプロジェクトの並びの状態と操作。役目ごとの hook（並びと絞り込み useProjectList・選んでいるプロジェクト useShownProject・
 * 開閉 useProjectFolds・グループの見出しの開閉 useGroupFolds・並べ替え useProjectDrag と useSlotReorder・スワイプとショートカット useProjectMoves）を組み、出し分けとサイドバーの枠を置く。
 * 表示は ProjectNav（ProjectList）
 */
export function useProjectNav(chats: Record<number, Chat[]>) {
  const route = useRoute();
  const { projects } = useProjects();
  const list = useProjectList(chats);
  const { layout, visible, ordered, archived } = list;
  const { layout: groupLayout } = useProjectGroups();
  const drag = useProjectDrag(ordered.map((p) => p.id));
  const slots = useSlotReorder();
  // 下の丸の右クリックメニュー（プロジェクトに対する操作）
  const projectMenu = useProjectMenu(projects);
  const { collapsedMap, fold } = useProjectFolds(projects, visible, ordered);
  const [compact] = useSetting(VIEW_SETTINGS.chatCompact);
  const [compactProjects] = useSetting(VIEW_SETTINGS.projectCompact);
  // 出すのは保存の値（どのウィンドウも同じ）と開いた画面のプロジェクトから決めたもの（決め方は currentProjectModel。出せなければ利用者のプロジェクトの先頭）
  const routeProject = routeProjectId(route);
  const shown = useShownProject(ordered, list.loaded, routeProject);
  const index = Math.max(0, ordered.findIndex((p) => p.id === shown.shown));
  const current = ordered.at(index);

  // 出し分け（ProjectNav・ProjectList が描き分ける形）と、サイドバーの枠（キーの操作が行の表と一緒に読む。描いた直後に置く）
  const shape = navLayout(list.view, {
    userProjects: hasUserProjects(projects),
    groupActive: list.groupFilter.active,
    visibleUser: hasUserProjects(visible),
    orderedUser: hasUserProjects(ordered),
    shownCount: ordered.length,
    archivedCount: archived.length,
    searchKeyword: list.allSearch.keyword,
  });
  // 見出しと中のプロジェクトの木（検索の間は、中身のないグループの見出しを出さない。絞り込みの間は、選んだグループの見出しだけを出す）。枠には、縦並びで閉じたグループの中を入れない
  const forceOpen = shape.kind === "projects" && shape.forceOpen;
  const sections = navSections(ordered, list.isArchived, groupLayout, { hideEmpty: forceOpen, selected: list.groupFilter.selected });
  const groupFolds = useGroupFolds(sections, forceOpen);
  const pages = layout === "stack" ? openPageIds(sections, groupFolds.isOpen) : ordered.map((p) => p.id);
  const frame = sidebarFrame(shape, layout, { shown: pages, common: visible.find(isCommonProject)?.id ?? null, table: current?.id ?? null });
  useLayoutEffect(() => {
    frameCell.set(frame);
    return () => frameCell.set(NO_FRAME);
  }, [frame]);

  // 最後に見ていた画面を覚え、別ウィンドウからの頼みを受ける（どちらもメインのウィンドウだけ）
  useProjectScreens(route);
  const openGroupOf = useOpenGroupOnVisit(route, layout === "stack");
  /** 横スライドで切り替えたプロジェクトを、右側にも表示する（最後に見ていた画面。サイドバーの別ウィンドウからはメインのウィンドウの覚えで） */
  const showProject = (id: number) => {
    if (layout === "stack" || routeProject === id) return;
    showProjectScreen(id);
  };
  const go = (to: number) => {
    const target = ordered[Math.min(Math.max(to, 0), ordered.length - 1)];
    if (!target) return;
    shown.pick(target.id);
    openGroupOf(target);
    showProject(target.id);
  };
  const swipe = useProjectMoves({ layout, ordered, index, current, go });

  return {
    projects,
    pending: list.pending,
    layout,
    /** 描き分ける形（navLayoutModel） */
    shape,
    /** すべて閉じる / 開く（一覧の上の見出しの行） */
    fold,
    /** 要対応の数（⚙ のポップオーバーの「要対応」の行） */
    waitingCount: list.waitingCount,
    /** しまったものを除いた並び / 絞り込みも通した並び（画面に出す順） */
    visible,
    ordered,
    archived,
    isArchived: list.isArchived,
    /** 見出しと中のプロジェクトの木（navSectionsModel）と、グループの見出しの開閉 */
    sections,
    groupFolds,
    /** プロジェクトのドラッグと、グループの見出しの並べ替え */
    drag,
    slots,
    /** 横スライドで表示中のプロジェクトの位置と、位置で切り替える操作 */
    index,
    go,
    swipe,
    waitingOnly: list.waitingOnly,
    setWaitingOnly: list.setWaitingOnly,
    groupFilter: list.groupFilter,
    showArchived: list.showArchived,
    setShowArchived: list.setShowArchived,
    searchAll: list.searchAll,
    setSearchAll: list.setSearchAll,
    allSearch: list.allSearch,
    collapsedMap,
    compact,
    compactProjects,
    projectMenu,
  };
}

export type ProjectNavController = ReturnType<typeof useProjectNav>;
