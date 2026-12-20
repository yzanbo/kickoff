import { useLayoutEffect, useState } from "react";
import type { Chat } from "@shared/chat/types";
import { stateCounts, type CountedColumn } from "@shared/chat/stateCounts";
import type { ChatGroup } from "@shared/groups/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { projectTone } from "@/features/projects/ui";
import { groupsApi } from "@/features/groups/ui";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { useProgressivePage } from "@/foundation/ui/hooks/useProgressiveRows";
import { useChatDragging, useChatLayout } from "@/features/chatList/ui";
import { NO_CHATS, useChatStates, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { useGroupSections } from "./useGroupSections";
import { useWorkspaceRows } from "./useWorkspaceRows";
import { useChatRowReorder } from "./useChatRowReorder";
import { useSidebarBucketColors } from "./bucketColor";
import { useWorkspaceDrops } from "./useWorkspaceDrops";
import { useChatRowRenderer } from "./useChatRowRenderer";
import { workspaceHeads } from "./sidebarHeads";
import { familyCounts, familyIndex } from "./familyCounts";
import { pageTableId } from "./rowOrderModel";
import { projectFold } from "./sidebarFrameModel";
import { rowTables } from "./sidebarStores";

/** サイドバーの 1 つのプロジェクトのページに渡すもの（見出しのカードのドラッグは描く部品だけが受ける） */
export interface WorkspacePageInput {
  project: Project;
  chats: Chat[];
  groups: ChatGroup[];
  hidden: boolean;
  /** チャット一覧を閉じているか（縦並びの「すべて閉じる・開く」で変えるので、外で持つ） */
  collapsed: boolean;
  onCollapsedChange: (projectId: number, collapsed: boolean) => void;
  /** すべてのプロジェクトをまたぐ検索欄（縦並びの上）の検索語。プロジェクトの検索欄が空のときに使う */
  searchAll?: string;
}

/** サイドバーの 1 つのプロジェクトのページの状態と操作（行の表・見出しの表・落とし先・絞り込み・グループの作り始め）。描くのは WorkspacePage */
export function useWorkspacePage({ project, chats, groups, hidden, collapsed, onCollapsedChange, searchAll = "" }: WorkspacePageInput) {
  const route = useRoute();
  const { grouping, setGrouping, order } = useChatLayout();
  // 見出しのクリックでチャット一覧を開閉する
  const toggleCollapsed = () => onCollapsedChange(project.id, !collapsed);
  // 選んでいる = いまの画面がこのプロジェクト（カンバン・チャットなど）
  const isActive = routeProjectId(route) === project.id;
  // 要対応・状態ごとの数で数えるチャット（アーカイブしていないもの。子チャットも入れる）
  const counted = useChatsWithChildrenByProject()[project.id] ?? NO_CHATS;
  const { pending } = useChatStates();
  // 閉じたまとまりの見出しの状態ごとの数（子チャットも親のまとまりに数える）
  const families = familyIndex(counted);
  // まとまりの見出しの色（「まとまりを色付きで表示」のとき。タブの列のまとまりと同じ色）と、見出しの右クリックでの切り替え
  const colors = useSidebarBucketColors(grouping, project.id);
  const sections = useGroupSections({ project, groups, menuExtra: colors.menuItem });
  // 同じまとまりの中のチャットの行をドラッグで並べ替える（手動の並び。最近順・状態順なら手動に切り替わる。どの行で受けるかは行の表が範囲から決める）
  const rowReorder = useChatRowReorder(project.id, chats, !collapsed);
  const common = isCommonProject(project);
  const list = useWorkspaceRows({
    projectId: project.id,
    chats,
    counted,
    groupIds: groups.map((g) => g.id),
    ungroupedAt: sections.ungroupedAt,
    searchAll,
    collapsed,
    common,
    reorderScope: rowReorder.scope,
  });
  // 行の表を、キーの操作が読む登録先に置く（描いた直後。開閉はプロジェクトの p<ID>）
  useLayoutEffect(() => rowTables.set(pageTableId(project.id), { table: list.table, fold: projectFold(project.id) }), [project.id, list.table]);
  // 一覧を開いた直後（まとめ方・並び順・開閉・アーカイブ済みを出すか・チャットが届いたかが変わったとき）は画面に入る数の行だけを描き、
  // 最初の描画のあとに残りを描く（見えていない裏のページは初めは描かない）
  const rowBudget = useProgressivePage(`${grouping}/${order}/${collapsed ? 1 : 0}/${list.showArchived ? 1 : 0}/${chats.length > 0 ? 1 : 0}`, hidden);
  // 「アーカイブ済み」へ落とすとアーカイブ・見出しの下の一覧へ落とすと戻す・ほかのプロジェクトのチャットを落とすと移す（どれも確かめてから）
  const drops = useWorkspaceDrops(project);
  const chatDragging = useChatDragging();
  const rows = useChatRowRenderer();

  // 自分で作ったグループを作り始める入力欄
  const [creating, setCreating] = useState(false);
  const startCreate = () => {
    if (collapsed) toggleCollapsed();
    // 作ったグループが見えるよう、グループでまとめる表示にする
    if (grouping !== "group") setGrouping("group");
    setCreating(true);
  };
  const createGroup = (name: string) => {
    setCreating(false);
    void groupsApi.createGroup(project.id, name);
  };

  const { stateFilter, setStateFilter } = list.filter;
  const filterByState = (next: CountedColumn | null) => {
    setStateFilter(next);
    // 閉じているときに絞ったら、開いて見せる
    if (next && collapsed) toggleCollapsed();
  };

  return {
    isActive,
    toggleCollapsed,
    /** 見出しのカードの状態ごとの数 */
    counts: stateCounts(counted, pending),
    sections,
    colors,
    rowReorder,
    list,
    /** 状態で絞る（閉じているときに絞ったら開く） */
    stateFilter,
    filterByState,
    rowBudget,
    drops,
    chatDragging,
    rows,
    creating: { on: creating, start: startCreate, submit: createGroup, cancel: () => setCreating(false) },
    // 共通は、チャットがなければ案内（CommonChatsEmpty）の「新しいチャット」だけを出す（一覧の「最初のチャットを始める」と二重にしない。行の表も案内を出さない）
    commonEmpty: common && list.counts.chats === 0,
    tone: projectTone(project),
    heads: workspaceHeads({ projectId: project.id, draftCounts: list.draftCounts, colors, sections, drops, familyCountsOf: (chats) => familyCounts(chats, families, pending) }),
  };
}
