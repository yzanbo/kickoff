import { createElement, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import type { ChatGroup } from "@shared/groups/types";
import type { Project } from "@shared/projects/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { NewChatItem } from "@/features/chat/ui";
import { open } from "@/foundation/ui/navigation/open";
import { cx } from "@/foundation/ui/lib/cx";
import { confirmDeleteGroup, groupsSettings, UNGROUPED_SORT_ID, ungroupedPosition, groupsApi, useGroupMenu } from "@/features/groups/ui";
import { dropChatsToGroup, targetMarkClass, useGroupTargets } from "@/features/chatList/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { setDraftGroup } from "@/features/chatPanel/ui";
import type { SidebarDropTypes } from "./sidebarDrops";

/** サイドバーのグループ 1 つに渡す、見出しの操作の束（メニュー・名前の変更・ドロップ先・並べ替え） */
export interface GroupSectionProps {
  menu: { openFor: (group: ChatGroup, e: MouseEvent, read?: ReactNode) => void; button: (group: ChatGroup, read?: ReactNode) => ReactNode };
  renaming: boolean;
  onRenameStart: () => void;
  onRenameEnd: () => void;
  /** ドロップ先・並べ替えの見た目（チャットと下書きを受け取る） */
  dropClass?: string;
  dropProps: Record<string, unknown>;
  dragProps?: { onDragStart: (e: DragEvent) => void; onDragEnd: () => void };
}

/**
 * サイドバーの自分で作ったグループの操作（プロジェクトごとに 1 つ）: 「…」メニュー（新しいチャット・名前を変更・削除）・名前の変更中のグループ・
 * ドロップ先（チャットはそのグループへ、アーカイブ済みのチャットは確かめて戻してそのグループへ、ほかのプロジェクトのチャットは確かめてこのプロジェクトへ移してそのグループへ、グループの見出しはその位置へ並べ替える）。グループごとの束は sectionProps(group) で取る。
 * 「No Chat Group」もグループと同じく見出しのドラッグでグループの間へ並べ替え、位置（ungroupedAt。前にあるグループの数）を
 * 全プロジェクトのボードのグループの列と同じ設定（groupsSettings.ungroupedAt。プロジェクトごと）に覚える（覚えていなければいちばん下）。
 * menuExtra はメニューの下に足す項目（「まとまりを色付きで表示」）
 */
export function useGroupSections({ project, groups, menuExtra }: { project: Project; groups: ChatGroup[]; menuExtra?: ReactNode }) {
  const projectId = project.id;
  const [renaming, setRenaming] = useState<number>();
  const removeGroup = async (group: ChatGroup) => {
    if (await confirmDeleteGroup(group)) await groupsApi.deleteGroup(group.id);
  };
  // グループの「…」メニュー（右クリックでも開く）
  const menu = useGroupMenu({
    // チャットの右クリックと同じく、どこで始めるか（グループのバッジと作業場所のバッジ「本体」）を項目の右に添える
    lead: (g) => createElement(NewChatItem, { place: { projectId: g.project_id, group: g.id }, sameAs: "", onSelect: () => open({ kind: "newChat", projectId, groupId: g.id }) }),
    onRename: (g) => setRenaming(g.id),
    onDelete: (g) => void removeGroup(g),
    extra: menuExtra,
  });
  const [savedUngroupedAt, setUngroupedAt] = useSetting(groupsSettings.ungroupedAt(projectId));
  const ungroupedAt = ungroupedPosition(savedUngroupedAt, groups.length, true);
  // グループの並びは DB、「No Chat Group」の位置は画面に覚える（変わった方だけ書く）
  const { reorder, markOf, dropProps } = useGroupTargets<SidebarDropTypes>({
    projectId,
    groups,
    ungroupedAt,
    onReorder: (ids, at) => {
      if (at !== undefined && at !== ungroupedAt) setUngroupedAt(at);
      if (ids.some((id, i) => id !== groups[i]?.id)) void groupsApi.reorderGroups(projectId, ids);
    },
    on: {
      // 運んだチャット（選んでいた複数も）: グループを移す・アーカイブ済みは確かめて戻して入れる・子チャットだけのものは確かめて親から外して入れる・
      // ほかのプロジェクトのものは確かめてからこのプロジェクトへ移して入れる（No Chat Group ならグループなし。確かめは 1 回）
      chats: (plan, groupId, note) =>
        void dropChatsToGroup(plan, { project, groupId, groups, note }).catch(reportFailure("グループを移せませんでした")),
      // 送る前の新しいチャット（下書き）は、作成先のグループを変える（送ったときにそのグループに入る）
      draft: (draft, groupId) => setDraftGroup(draft, groupId ?? undefined, groups.find((g) => g.id === groupId)?.name),
    },
    handles: { archived: true, foreign: true, child: true },
    kinds: { group: "group", ungrouped: "ungrouped" },
  });
  return {
    sectionProps: (group: ChatGroup): GroupSectionProps => ({
      menu,
      renaming: renaming === group.id,
      onRenameStart: () => setRenaming(group.id),
      onRenameEnd: () => setRenaming(undefined),
      dropClass: targetMarkClass(markOf(group.id)),
      dropProps: { ...dropProps(group.id), ...reorder.attrsFor(group.id) },
      dragProps: reorder.handle(group.id),
    }),
    /** グループの並びの中の「No Chat Group」の位置（前にあるグループの数） */
    ungroupedAt,
    /** 「No Chat Group」のまとまり（見出しと中身を包む要素）: ドロップ先（チャットをグループから外す・並べ替えの位置）と、見出しのドラッグ */
    ungrouped: {
      className: cx("custom-group", targetMarkClass(markOf(null))),
      dropProps: { ...dropProps(null), ...reorder.attrsFor(UNGROUPED_SORT_ID) },
      dragProps: reorder.handle(UNGROUPED_SORT_ID),
    },
    /** 開いているメニュー（プロジェクトの要素の中に描く） */
    menuElement: menu.menu,
  };
}
