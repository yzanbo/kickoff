import { useLayoutEffect } from "react";
import type { Chat } from "@shared/chat/types";
import { hasUserProjects, isCommonProject } from "@shared/projects/kinds";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { useProjects, useProjectMenu } from "@/features/projects/ui";
import { chatListSettings } from "@/features/chatList/ui";
import { showProjectScreen, useProjectScreens } from "./projectScreen";
import { useProjectList } from "./useProjectList";
import { useProjectFolds } from "./useProjectFolds";
import { useProjectReorder } from "./useProjectReorder";
import { useProjectMoves } from "./useProjectMoves";
import { useShownProject } from "./useShownProject";
import { navLayout } from "./navLayoutModel";
import { NO_FRAME, sidebarFrame } from "./sidebarFrameModel";
import { frameCell } from "./sidebarStores";

/**
 * サイドバーのプロジェクトの並びの状態と操作。役目ごとの hook（並びと絞り込み useProjectList・選んでいるプロジェクト useShownProject・
 * 開閉 useProjectFolds・並べ替え useProjectReorder・スワイプとショートカット useProjectMoves）を組み、出し分けとサイドバーの枠を置く。
 * 表示は ProjectNav（ProjectList）
 */
export function useProjectNav(chats: Record<number, Chat[]>) {
  const route = useRoute();
  const { projects } = useProjects();
  const list = useProjectList(chats);
  const { layout, visible, ordered, archived } = list;
  const reorder = useProjectReorder(list.sorted);
  // 下の丸の右クリックメニュー（プロジェクトに対する操作）
  const projectMenu = useProjectMenu(projects);
  const { collapsedMap, fold } = useProjectFolds(projects, visible, ordered);
  const [compact] = useSetting(chatListSettings.compact);
  const [compactProjects] = useSetting(chatListSettings.projectCompact);
  // 出すのは保存の値（どのウィンドウも同じ）と開いた画面のプロジェクトから決めたもの（決め方は currentProjectModel。出せなければ利用者のプロジェクトの先頭）
  const routeProject = routeProjectId(route);
  const shown = useShownProject(ordered, list.loaded, routeProject);
  const index = Math.max(0, ordered.findIndex((p) => p.id === shown.shown));
  const current = ordered.at(index);

  // 出し分け（ProjectNav・ProjectList が描き分ける形）と、サイドバーの枠（キーの操作が行の表と一緒に読む。描いた直後に置く）
  const shape = navLayout(list.view, {
    userProjects: hasUserProjects(projects),
    tagActive: list.tagFilter.active,
    visibleUser: hasUserProjects(visible),
    orderedUser: hasUserProjects(ordered),
    shownCount: ordered.length,
    archivedCount: archived.length,
    searchKeyword: list.allSearch.keyword,
  });
  const frame = sidebarFrame(shape, layout, { shown: ordered.map((p) => p.id), common: visible.find(isCommonProject)?.id ?? null, table: current?.id ?? null });
  useLayoutEffect(() => {
    frameCell.set(frame);
    return () => frameCell.set(NO_FRAME);
  }, [frame]);

  // 最後に見ていた画面を覚え、別ウィンドウからの頼みを受ける（どちらもメインのウィンドウだけ）
  useProjectScreens(route);
  /** 横スライドで切り替えたプロジェクトを、右側にも表示する（最後に見ていた画面。サイドバーの別ウィンドウからはメインのウィンドウの覚えで） */
  const showProject = (id: number) => {
    if (layout === "stack" || routeProject === id) return;
    showProjectScreen(id);
  };
  const go = (to: number) => {
    const target = ordered[Math.min(Math.max(to, 0), ordered.length - 1)];
    if (!target) return;
    shown.pick(target.id);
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
    reorder,
    /** 横スライドで表示中のプロジェクトの位置と、位置で切り替える操作 */
    index,
    go,
    swipe,
    waitingOnly: list.waitingOnly,
    setWaitingOnly: list.setWaitingOnly,
    tagFilter: list.tagFilter,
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
