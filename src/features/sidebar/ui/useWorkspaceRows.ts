import { useMemo, useState } from "react";
import type { Chat } from "@shared/chat/types";
import type { CountedColumn } from "@shared/chat/stateCounts";
import { useChatStates, useChatSearch, useChildChats } from "@/features/chat/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { useChatListBuckets, useChatLayout } from "@/features/chatList/ui";
import { VIEW_SETTINGS } from "./viewSettings";
import { inboxSections, waitingSince } from "./inboxOrder";
import { splitPinnedDrafts } from "./sidebarDrafts";
import { useProjectDrafts } from "./DraftRows";
import { useDraftPlacement } from "./useDraftPlacement";
import { draftSlots, keepEmptyBucket, mainRowChats, pageBuckets, pageChats, pageFlags } from "./pageBucketsModel";
import { pageRowTable } from "./rowTableModel";

const NO_DRAFTS: PlacedDraft[] = [];

/**
 * まとめ方・並び順と、見え方の印（pageFlags）。hook の戻り値として受ける（React Compiler は、ふつうの関数が返した物から取り出した値を
 * あとで書き換わりうるとみなし、それを依存に持つ useMemo を保てずに useWorkspaceRows ごと最適化から外す。hook の戻り値は書き換えない値として扱う）
 */
function usePageFlags(keyword: string, stateFilter: CountedColumn | null) {
  const { grouping, order } = useChatLayout();
  // 要対応の出し方（オン・オフ・一覧の上 / プロジェクト内の上 / 要対応だけ・並べ方）
  const [waitingOn] = useSetting(VIEW_SETTINGS.waitingOn);
  const [waitingScope] = useSetting(VIEW_SETTINGS.waitingScope);
  const [waitingOrder] = useSetting(VIEW_SETTINGS.waitingOrder);
  return { grouping, order, ...pageFlags({ grouping, chatOrder: order, waitingOn, waitingScope, waitingOrder, keyword, stateFilter }) };
}

/**
 * サイドバーの 1 プロジェクトの行の表（設定と店の値を集めて、純粋な関数に渡すだけ）: 出すチャットの絞り込み（pageChats）→ まとまり分けと並べ直し
 * （chatList の useChatListBuckets。No Chat Group はグループの並びの中の位置）→ 上から並ぶまとまり（pageBuckets）→ 行の表（pageRowTable）。
 * 下書きの置き場（useDraftPlacement）はタブの列の位置を読むので hook のまま
 */
export function useWorkspaceRows({
  projectId,
  chats,
  counted,
  groupIds,
  ungroupedAt,
  searchAll,
  collapsed,
  common,
  reorderScope,
}: {
  projectId: number;
  chats: Chat[];
  /** 要対応・状態ごとの数で数えるチャット（アーカイブしていないもの。子チャットも入れる）。要対応・状態で絞るときは、合う子チャットも行に出す */
  counted: Chat[];
  /** プロジェクトのすべてのグループの ID（並び順。絞り込みで出していないグループも） */
  groupIds: readonly number[];
  /** グループの並びの中の「No Chat Group」の位置（useGroupSections が覚えた値を解いたもの。覚えていなければいちばん下） */
  ungroupedAt: number;
  searchAll: string;
  /** チャット一覧を閉じているか（閉じている間は、作業場所で分けるためのワークツリーの一覧を読みに行かない） */
  collapsed: boolean;
  /** 共通の枠（チャットがなければ、一覧の案内は CommonChatsEmpty に任せる） */
  common: boolean;
  /** 手動の並べ替えの範囲（useChatRowReorder の scope） */
  reorderScope: ReadonlyMap<number, string>;
}) {
  const [showArchived] = useSetting(VIEW_SETTINGS.showArchivedChats);
  // プロジェクト内の検索: チャット名と、やり取りの中身（サーバーで全文検索）の両方で絞り込む
  const [query, setQuery] = useState("");
  const { keyword, matches } = useChatSearch(query || searchAll);
  // 見出しの状態の数を押して、その状態のチャットだけに絞る（このプロジェクトだけ。もう一度押すと戻す）
  const [stateFilter, setStateFilter] = useState<CountedColumn | null>(null);
  const { grouping, order, waitingOnly, filtering, showDrafts, nestedDrafts, showWaitingTop, childMark } = usePageFlags(keyword, stateFilter);
  const { stateOf, approvals } = useChatStates();
  // 子チャット（親ごと。サイドバーの一覧には並べず、親の行の中に開閉で出す。アーカイブ済みはサイドバーの表示の切り替えに従う）
  const childrenOf = useChildChats({ archived: showArchived });
  // 送る前の新しいチャット（下書き）。グループ・作業場所でまとめるときは作成先のまとまりの中（もうないグループのものはグループなし）、まとめないときはいちばん上
  // （ピン留めしたものは「固定」）
  const allDrafts = useProjectDrafts(projectId);
  const { drafts, pinnedDrafts } = useMemo(() => splitPinnedDrafts(allDrafts, grouping === "none"), [allDrafts, grouping]);

  const shown = useMemo(() => pageChats(chats, counted, { matches, stateOf, waitingOnly, stateFilter, showArchived }), [chats, counted, showArchived, waitingOnly, matches, stateOf, stateFilter]);
  // 描く行は、絞り込んだチャットを、No Chat Group を覚えた位置に置いて並べる（並びを写す所は絞り込まず、No Chat Group をいちばん下に置く。useChatOrder）
  const buckets = useChatListBuckets(shown, {
    project: projectId,
    drafts: nestedDrafts && showDrafts ? drafts : NO_DRAFTS,
    keepEmpty: keepEmptyBucket(filtering),
    place: { at: ungroupedAt, groupIds },
    idle: collapsed,
  });
  const mainRows = useMemo(() => mainRowChats(buckets), [buckets]);

  // 手動の並びのときは、下書きの行をタブの列での位置に合わせてチャットの行の間に置く（置かないものは、まとまりのいちばん上）
  const topDrafts = showDrafts && !nestedDrafts ? drafts : NO_DRAFTS;
  const slots = useMemo(() => draftSlots(buckets, nestedDrafts, topDrafts, mainRows), [nestedDrafts, buckets, topDrafts, mainRows]);
  const draftsAfter = useDraftPlacement(slots, chats, projectId, order === "manual" && !collapsed);

  // 要対応の「プロジェクト内の上に」: このプロジェクトの待っているチャットを、いちばん上のまとまりに状態順で並べる（下のいつもの一覧にも残す）
  const waitingTop = useMemo(
    () => (showWaitingTop ? inboxSections(counted, stateOf, (chat, state) => waitingSince(chat, state, approvals)).flatMap((s) => s.chats) : []),
    [showWaitingTop, counted, stateOf, approvals],
  );

  const visibleCount = shown.filter((c) => !c.archived_at).length;
  const chatCount = chats.filter((c) => !c.archived_at).length + allDrafts.length;
  const page = pageBuckets({
    projectId,
    buckets,
    mainRows,
    grouping,
    hasGroups: groupIds.length > 0,
    waitingTop,
    topDrafts,
    pinnedDrafts: showDrafts ? pinnedDrafts : NO_DRAFTS,
    draftsAfter,
    filtering,
    visibleCount,
    commonEmpty: common && chatCount === 0,
  });
  const table = pageRowTable(page.buckets, {
    projectId,
    layout: page.layout,
    forceOpen: filtering,
    childMark,
    draftsAfter,
    childrenOf,
    reorderScope,
  });

  return {
    filter: { query, setQuery, keyword, stateFilter, setStateFilter, filtering },
    /** 行の表（BucketTree に渡す） */
    table,
    /** 見出しの数に足す下書きの数（まとまりのキー → 数） */
    draftCounts: page.layout.draftCounts,
    /** 親の ID → 子チャット（子の行の開閉の行で、子孫の様子を数える） */
    childrenOf,
    showArchived,
    counts: {
      /** アーカイブしていないチャットの数（絞り込む前。下書きも数える） */
      chats: chatCount,
      /** 絞り込んだあとのアーカイブしていないチャットの数（下書きは含めない） */
      visible: visibleCount,
    },
  };
}
