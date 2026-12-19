import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { hasUserProjects, isCommonProject } from "@shared/projects/kinds";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { foldAll, useFolds } from "@/foundation/ui/hooks/useFold";
import { useCommandHandler } from "@/foundation/ui/commands";
import { href, routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { projectsSettings, projectsApi, reorderableIds, useProjects, useVisibleProjects, loadCurrentProject, saveCurrentProject, useProjectMenu, firstTargetOf, useSavedCurrentProject } from "@/features/projects/ui";
import { chatListSettings, projectKey } from "@/features/chatList/ui";
import { waitingChats, useApprovalsLoaded, useChatStates, useChatSearch, useChatsLoaded, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { PROJECT_DRAG_TYPE } from "@/features/chatList/ui";
import { useWorkspaceSwipe } from "./useWorkspaceSwipe";
import { projectMoves } from "./commands";
import { useAllDrafts, useDraftPlacesArrived } from "@/features/chatPanel/ui";
import { foldTargets, samePinGroup } from "./projectListModel";
import { showProjectScreen, useProjectScreenReceiver } from "./projectScreen";
import { pickCurrent } from "./currentProjectModel";
import { filtersByWaiting, navLayout } from "./navLayoutModel";
import { NO_FRAME, sidebarFrame } from "./sidebarFrameModel";
import { frameCell } from "./sidebarStores";

/**
 * サイドバーのプロジェクトの並びの状態と操作（並べ方・並び順・しまったものを出すか・要対応だけ・検索・
 * いま選んでいるプロジェクトと切り替え・ショートカット・スワイプ・すべて閉じる / 開く）。表示は ProjectNav（ProjectList）
 */
export function useProjectNav(chats: Record<number, Chat[]>) {
  const route = useRoute();
  const { projects, loaded: projectsLoaded } = useProjects();
  const { pending } = useChatStates();
  // 横スライド / 縦並び
  const [layout] = useSetting(storage.settings.layout);
  // しまった（アーカイブした）プロジェクトは、下の行の切り替えで出したときだけ、いちばん下に並べる（並べ替えはできない）
  const [showArchived, setShowArchived] = useSetting(storage.settings.showArchivedProjects);
  // サイドバーでの並び順（上に固定したもの → ドラッグで並べ替えた順 / 最近動いた順）と、タグでの絞り込み（見出しの「タグ」。
  // 合わないプロジェクトは、固定・しまったものも含めて出さない）。sorted は絞り込む前のしまっていないもの
  const [projectOrder, setProjectOrder] = useSetting(projectsSettings.listOrder);
  const { active: sorted, visible, archived, tagFilter } = useVisibleProjects();
  // 要対応だけを出すときは、要対応のチャットか、送る前の新しいチャット（下書き）があるプロジェクトだけを並べる（チャットの一覧も開いて見せる）
  const [waitingOnly, setWaitingOnly] = useSetting(storage.settings.waitingOnly);
  // オンのときの出し方 × 並べ方。プロジェクトとチャットを絞るのは「要対応だけ × プロジェクト別」のときだけ
  const [waitingScope] = useSetting(storage.settings.waitingScope);
  const [waitingOrder] = useSetting(storage.settings.waitingOrder);
  const view = { layout, waitingOn: waitingOnly, waitingScope, waitingOrder };
  const filterByWaiting = filtersByWaiting(view);
  const [compact] = useSetting(chatListSettings.compact);
  const [compactProjects] = useSetting(chatListSettings.projectCompact);
  const drafts = useAllDrafts();
  // 要対応の数（タグで絞り込んでいれば、出しているプロジェクトの分だけ。しまったプロジェクトは数えない。子チャットも数える）
  const counted = useChatsWithChildrenByProject();
  const waitingCount = visible.reduce((n, p) => n + waitingChats(counted[p.id] ?? [], pending).length, 0);
  const hasWaiting = (p: Project) => waitingChats(counted[p.id] ?? [], pending).length > 0 || drafts.some((d) => d.projectId === p.id);
  // すべてのプロジェクトをまたぐ検索（縦並びの上の欄）: 一致するチャットがあるプロジェクトだけを並べ、一覧も開いて見せる
  const [searchAll, setSearchAll] = useState("");
  const allSearch = useChatSearch(layout === "stack" ? searchAll : "");
  const [showArchivedChats] = useSetting(chatListSettings.showArchived);
  const hasMatch = (p: Project) => (chats[p.id] ?? []).some((r) => (!r.archived_at || showArchivedChats) && allSearch.matches(r));
  const base = filterByWaiting ? visible.filter(hasWaiting) : showArchived ? [...visible, ...archived] : visible;
  const ordered = allSearch.keyword ? base.filter(hasMatch) : base;
  const isArchived = (id: number) => archived.some((p) => p.id === id);
  // ドラッグでの並べ替え（縦並びのカード・横スライドとアイコンの列の丸で共通。しまったもの・いつも先頭の共通は除く）。
  // タグで絞り込んでいても、隠れたものを含む並び全体の中で動かす（隠れたものの位置を崩さない）。
  // 最近動いた順でも並べ替えられ、落とすと手動の並びに切り替える（見えている並びのまま、動かしたものだけが動く）
  const projectIds = reorderableIds(sorted);
  const reorder = useReorder({
    keys: projectIds,
    type: PROJECT_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    can: (id) => projectIds.includes(id),
    // 固定したものはいつも先に並ぶので、固定したものとしていないものの境をまたぐ所には線を出さない（落とした所に収まる所だけ）
    canDrop: (from, to) => samePinGroup(sorted, from, to),
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      void projectsApi.reorderProjects(moveInList(projectIds, from, to, side) ?? projectIds);
      if (projectOrder !== "manual") setProjectOrder("manual");
    },
  });
  const [currentId, setCurrentId] = useState(loadCurrentProject);
  // ほかのウィンドウ（別ウィンドウのサイドバー）で選び直したら、このウィンドウの選んでいるものも合わせる（古いまま保存し直さないように）
  const savedId = useSavedCurrentProject();
  useEffect(() => {
    if (savedId !== undefined) setCurrentId(savedId);
  }, [savedId]);
  // 下の丸の右クリックメニュー（プロジェクトに対する操作）
  const projectMenu = useProjectMenu(projects);
  // チャット一覧の開閉（プロジェクトのまとまりのキーで覚える。見出しの行の「すべて閉じる / 開く」でそろえる）。set は参照が変わらない（memo したページに渡す）。
  // 読むのは描くページ（共通だけのときは、並びから外れた共通も）
  const projectFolds = useFolds(
    "sidebar",
    foldTargets(projects, visible, ordered).map((p) => projectKey(p.id)),
  );
  const { set: setProjectOpen } = projectFolds;
  const setCollapsed = useCallback((id: number, collapsed: boolean) => setProjectOpen(projectKey(id), !collapsed), [setProjectOpen]);
  const collapsedMap = { get: (id: number) => !projectFolds.isOpen(projectKey(id)), set: setCollapsed };
  // 並びの元（プロジェクト・チャット・回答待ち・下書き。サイドバーの別ウィンドウの下書きはメインのウィンドウの写し）がすべて届いたか。
  // 届くまでの途中の並びの先頭で、選んでいるものを自動で書き換えない（起動したとき・別ウィンドウを開いたとき）
  const chatsLoaded = useChatsLoaded();
  const approvalsLoaded = useApprovalsLoaded();
  const draftsArrived = useDraftPlacesArrived();
  const sourcesReady = projectsLoaded && chatsLoaded && approvalsLoaded && draftsArrived;
  // 出すのは選んでいるもの。覚えがない・もうない・隠れているときは利用者のプロジェクトの先頭（1 つもなければ共通。並びの先頭の共通をいきなり選ばない）
  const { index, save } = pickCurrent(ordered, currentId, firstTargetOf(ordered), sourcesReady);
  const current = ordered.at(index);

  // 出し分け（ProjectNav・ProjectList が描き分ける形）と、サイドバーの枠（キーの操作が行の表と一緒に読む。描いた直後に置く）
  const shape = navLayout(view, {
    userProjects: hasUserProjects(projects),
    tagActive: tagFilter.active,
    visibleUser: hasUserProjects(visible),
    orderedUser: hasUserProjects(ordered),
    shownCount: ordered.length,
    archivedCount: archived.length,
    searchKeyword: allSearch.keyword,
  });
  const frame = sidebarFrame(shape, layout, { shown: ordered.map((p) => p.id), common: visible.find(isCommonProject)?.id ?? null, table: current?.id ?? null });
  useLayoutEffect(() => {
    frameCell.set(frame);
    return () => frameCell.set(NO_FRAME);
  }, [frame]);

  // 開いた画面のプロジェクトにサイドバーも合わせる
  const routeProject = routeProjectId(route);
  useEffect(() => {
    if (routeProject !== null) setCurrentId(routeProject);
  }, [routeProject]);

  // プロジェクトごとに、最後に見ていた画面（URL）を覚えておく（横スライドで戻ってきたときに開く。アプリを閉じるまで）
  useEffect(() => {
    if (routeProject === null) return;
    // 新しいチャットの画面は覚えない（戻るたびに新しいチャットが開かないように）
    if (route.name === "newChat") return;
    // URL ではなく画面から作る（サイドバーの別ウィンドウの URL は別ウィンドウの行き先で、画面はメインのウィンドウのもの）
    writeSetting(storage.settings.lastHashByProject, { ...readSetting(storage.settings.lastHashByProject), [routeProject]: href(route) });
  }, [route, routeProject]);

  /** 横スライドで切り替えたプロジェクトを、右側にも表示する（最後に見ていた画面。サイドバーの別ウィンドウからはメインのウィンドウの覚えで） */
  const showProject = (id: number) => {
    if (layout === "stack" || routeProject === id) return;
    showProjectScreen(id);
  };
  useProjectScreenReceiver();

  // 保存するのは保存する値が替わったときだけ（同じプロジェクトの中身が変わって描き直したときに保存し直すと、
  // ほかのウィンドウで選び直した値を、このウィンドウの古い値で上書きする）。並びの元が届いて自動で選んだものを保存してよくなったときは、
  // 出すものが届く前と同じでも、保存の値と違えば 1 回書く（保存がないときも ⌘N の作成先をサイドバーにそろえる）
  useEffect(() => {
    if (save !== undefined && save !== loadCurrentProject()) saveCurrentProject(save);
  }, [save]);

  // 縦並びでは、選んだプロジェクト（ショートカット・開いた画面）が見えるところまでスクロールする
  useEffect(() => {
    if (layout !== "stack" || !current) return;
    document.querySelector(`.workspace-stack [data-project-id="${current.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [layout, current]);

  const go = (to: number) => {
    const target = ordered[Math.min(Math.max(to, 0), ordered.length - 1)];
    if (!target) return;
    setCurrentId(target.id);
    showProject(target.id);
  };
  // トラックパッドの 2 本指スワイプ・タッチのドラッグで隣のプロジェクトへ（縦スライドは縦方向で受け取る）
  const swipe = useWorkspaceSwipe({ index, count: ordered.length, current: current?.id, go, active: layout !== "stack", axis: layout === "rail" ? "y" : "x" });

  // ショートカット（コマンドの表は ./commands.ts）: ⌥⌘← / ⌥⌘→（縦スライドは ↑ / ↓ も）・⌃Tab / ⌃⇧Tab で前後、⌃1〜9 で n 番目
  useCommandHandler(projectMoves, (move) => {
    if ("at" in move) return go(move.at);
    if (move.vertical && layout !== "rail") return false;
    if (!move.wrap) return go(index + move.step);
    if (ordered.length > 1) go((index + move.step + ordered.length) % ordered.length);
  });

  // プロジェクトと、その中のまとまりをすべて閉じる・開く（縦並び・横スライドのどちらでも、見出しの行から）
  const allCollapsed = ordered.every((p) => collapsedMap.get(p.id));
  const setAllCollapsed = (on: boolean) => foldAll("sidebar", on);
  return {
    projects,
    pending,
    layout,
    /** 描き分ける形（navLayoutModel） */
    shape,
    /** すべて閉じる / 開く（一覧の上の見出しの行） */
    fold: { allCollapsed, set: setAllCollapsed },
    /** 要対応の数（⚙ のポップオーバーの「要対応」の行） */
    waitingCount,
    /** しまったものを除いた並び / 絞り込みも通した並び（画面に出す順） */
    visible,
    ordered,
    archived,
    isArchived,
    reorder,
    /** 横スライドで表示中のプロジェクトの位置と、位置で切り替える操作 */
    index,
    go,
    swipe,
    waitingOnly,
    setWaitingOnly,
    tagFilter,
    showArchived,
    setShowArchived,
    searchAll,
    setSearchAll,
    allSearch,
    collapsedMap,
    compact,
    compactProjects,
    projectMenu,
  };
}

export type ProjectNavController = ReturnType<typeof useProjectNav>;

/** プロジェクトのドラッグでの並べ替え（縦並びのカード・横スライドとアイコンの列の丸で共通。しまったものはつかめず、落とす先にもならない） */
export type ProjectReorder = ProjectNavController["reorder"];
