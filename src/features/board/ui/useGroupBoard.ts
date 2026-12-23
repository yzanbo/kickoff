import { createElement, useState } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { NewChatItem, useChats } from "@/features/chat/ui";
import { open } from "@/foundation/ui/navigation/open";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { confirmDeleteGroup, groupsSettings, groupsApi, useGroupMenu } from "@/features/groups/ui";
import { writeSetting } from "@/foundation/ui/storage";
import { useGroupDropTargets } from "./useGroupDropTargets";

export type GroupBoardState = ReturnType<typeof useGroupBoard>;

/**
 * グループの列（全プロジェクトのボードの列: グループ。ProjectGroupColumns）の状態と操作: そのグループに新しいチャットを作る・グループの名前を変える・削除する（「…」メニュー）、
 * 列へのドロップ（チャットを移す・ほかのプロジェクトのチャットは確かめてから移す・列を並べ替える）、失敗の文。絞り込み・検索・表示は全プロジェクトのボードのもの。
 * 「No Chat Group」もグループと同じく見出しのドラッグで並べ替え、位置をプロジェクトごとに覚える（groupsSettings.ungroupedAt。ボードとリスト・サイドバーで共通）。
 * ungroupedAt: いまの No Chat Group の位置（ボードのモデルが覚えた値から決めたもの。前にあるグループの数）。
 * beforeMove: グループを移す前に流すもの（タスクのレーンの中の列は、レーンのタスクにつなぐ。false ならグループも移さない）
 */
export function useGroupBoard({
  projectId,
  groups,
  ungroupedAt,
  beforeMove,
}: {
  projectId: number;
  groups: ChatGroup[];
  ungroupedAt: number;
  beforeMove?: (chats: Chat[]) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState<number>();
  const { error, guard } = useAction();
  // チャットの一覧を読み込めなかった理由（操作の失敗がなければ出す）
  const { error: loadError } = useChats({ projectId });

  const removeGroup = async (group: ChatGroup) => {
    if (await confirmDeleteGroup(group)) void guard(() => groupsApi.deleteGroup(group.id));
  };
  // グループの「…」メニュー（右クリックでも開く）
  const groupMenu = useGroupMenu({
    // チャットの右クリックと同じく、どこで始めるか（グループのバッジと作業場所のバッジ「本体」）を項目の右に添える
    lead: (g) => createElement(NewChatItem, { place: { projectId: g.project_id, group: g.id }, sameAs: "", onSelect: () => open({ kind: "newChat", projectId, groupId: g.id }) }),
    onRename: (g) => setRenaming(g.id),
    onDelete: (g) => void removeGroup(g),
  });
  // No Chat Group を並べ替えたら、その位置を覚える（ボードのモデルが読み直す）
  const setUngroupedAt = (at: number) => writeSetting(groupsSettings.ungroupedAt(projectId), at);
  // 列をドロップ先にする。チャットはその列のグループへ、グループ・「No Chat Group」の列はその位置へ並べ替える
  const { reorder, dropProps, dropClass } = useGroupDropTargets(projectId, "columns", {
    groups,
    ungroupedAt,
    setUngroupedAt,
    run: (task) => void guard(task),
    before: beforeMove,
  });

  return {
    projectId,
    renaming,
    setRenaming,
    /** 操作の失敗（なければチャットの一覧を読み込めなかった理由） */
    error: error ?? loadError,
    groupMenu,
    reorder,
    dropProps,
    dropClass,
    /** グループの並びの中の「No Chat Group」の位置（前にあるグループの数） */
    ungroupedAt,
    renameGroup: (group: ChatGroup, name: string) => {
      setRenaming(undefined);
      void guard(() => groupsApi.renameGroup(group.id, name));
    },
  };
}
