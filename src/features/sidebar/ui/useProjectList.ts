import { useState } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useVisibleProjects } from "@/features/projects/ui";
import { waitingChats, useApprovalsLoaded, useChatStates, useChatSearch, useChatsLoaded, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { useAllDrafts, useDraftPlacesArrived } from "@/features/chatPanel/ui";
import { VIEW_SETTINGS } from "./viewSettings";
import { filtersByWaiting, type NavView } from "./navLayoutModel";

/**
 * サイドバーに出すプロジェクトの並び（タグ・要対応だけ × プロジェクト別・縦並びの全体の検索・しまったものを出すかで絞った並び）と、
 * その元が届いたか。選んでいるプロジェクトは、この並びから決める（useShownProject）
 */
export function useProjectList(chats: Record<number, Chat[]>) {
  const { pending } = useChatStates();
  // 横スライド / 縦並び
  const [layout] = useSetting(VIEW_SETTINGS.layout);
  // しまった（アーカイブした）プロジェクトは、下の行の切り替えで出したときだけ、いちばん下に並べる（並べ替えはできない）
  const [showArchived, setShowArchived] = useSetting(VIEW_SETTINGS.showArchivedProjects);
  // サイドバーでの並び順（上に固定したもの → ドラッグで並べ替えた順 / 最近動いた順）と、タグでの絞り込み（見出しの「タグ」。
  // 合わないプロジェクトは、固定・しまったものも含めて出さない）。sorted は絞り込む前のしまっていないもの
  const { active: sorted, visible, archived, tagFilter, loaded: visibleLoaded } = useVisibleProjects();
  // 要対応だけを出すときは、要対応のチャットか、送る前の新しいチャット（下書き）があるプロジェクトだけを並べる（チャットの一覧も開いて見せる）
  const [waitingOnly, setWaitingOnly] = useSetting(VIEW_SETTINGS.waitingOn);
  // オンのときの出し方 × 並べ方。プロジェクトとチャットを絞るのは「要対応だけ × プロジェクト別」のときだけ
  const [waitingScope] = useSetting(VIEW_SETTINGS.waitingScope);
  const [waitingOrder] = useSetting(VIEW_SETTINGS.waitingOrder);
  const view: NavView = { layout, waitingOn: waitingOnly, waitingScope, waitingOrder };
  const filterByWaiting = filtersByWaiting(view);
  const drafts = useAllDrafts();
  // 要対応の数（タグで絞り込んでいれば、出しているプロジェクトの分だけ。しまったプロジェクトは数えない。子チャットも数える）
  const counted = useChatsWithChildrenByProject();
  const waitingCount = visible.reduce((n, p) => n + waitingChats(counted[p.id] ?? [], pending).length, 0);
  const hasWaiting = (p: Project) => waitingChats(counted[p.id] ?? [], pending).length > 0 || drafts.some((d) => d.projectId === p.id);
  // すべてのプロジェクトをまたぐ検索（縦並びの上の欄）: 一致するチャットがあるプロジェクトだけを並べ、一覧も開いて見せる
  const [searchAll, setSearchAll] = useState("");
  const allSearch = useChatSearch(layout === "stack" ? searchAll : "");
  const [showArchivedChats] = useSetting(VIEW_SETTINGS.showArchivedChats);
  const hasMatch = (p: Project) => (chats[p.id] ?? []).some((r) => (!r.archived_at || showArchivedChats) && allSearch.matches(r));
  const base = filterByWaiting ? visible.filter(hasWaiting) : showArchived ? [...visible, ...archived] : visible;
  const ordered = allSearch.keyword ? base.filter(hasMatch) : base;
  const isArchived = (id: number) => archived.some((p) => p.id === id);
  // 並びの元が届いたか（プロジェクトの一覧と、最近動いた順ならチャット。要対応だけ × プロジェクト別なら、チャット・回答待ち・下書きも。
  // サイドバーの別ウィンドウの下書きはメインのウィンドウの写し）。届くまでの途中の並びで、選んでいるものを自動で書き換えない（起動したとき・別ウィンドウを開いたとき）
  const chatsLoaded = useChatsLoaded(filterByWaiting);
  const approvalsLoaded = useApprovalsLoaded();
  const draftsArrived = useDraftPlacesArrived();
  const loaded = visibleLoaded && (!filterByWaiting || (chatsLoaded && approvalsLoaded && draftsArrived));
  return {
    pending,
    layout,
    /** 出し分け（navLayoutModel）が読む見え方 */
    view,
    /** タグで絞り込む前のしまっていないもの（並べ替えは、隠れたものを含むこの並びの中で動かす） */
    sorted,
    /** しまったものを除いた並び / 絞り込みも通した並び（画面に出す順） */
    visible,
    ordered,
    archived,
    isArchived,
    tagFilter,
    loaded,
    waitingCount,
    waitingOnly,
    setWaitingOnly,
    showArchived,
    setShowArchived,
    searchAll,
    setSearchAll,
    allSearch,
  };
}
