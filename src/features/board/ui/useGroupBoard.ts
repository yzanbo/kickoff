import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import type { BeforeChange, NewChatPlace } from "@/features/chat/ui";
import { useGroupActions } from "@/features/chatList/ui";
import { useGroupDropTargets } from "./useGroupDropTargets";

export type GroupBoardState = ReturnType<typeof useGroupBoard>;

/**
 * グループの列（全プロジェクトのボードの列: グループ。ProjectGroupColumns）の状態と操作: そのグループに新しいチャットを作る・グループの名前を変える・削除する（「…」メニュー）、
 * 列へのドロップ（チャットを移す・ほかのプロジェクトのチャットは確かめてから移す・列を並べ替える）。絞り込み・検索・表示は全プロジェクトのボードのもの。
 * 「No Chat Group」もグループと同じく見出しのドラッグで並べ替え、位置をプロジェクトごとに覚える（groupsSettings.ungroupedAt。ボードとリスト・サイドバーで共通）。
 * newChat: 列で新しいチャットを始める所（ボードのモデルが決めたもの。始められないレーンの中では null）。
 * ungroupedAt: いまの No Chat Group の位置（ボードのモデルが覚えた値から決めたもの。前にあるグループの数）。
 * beforeMove: 運んだチャットから、グループを移す前に（ほかのプロジェクトのチャットは、移したあとに）呼ぶものを作る（タスクのレーンの中の列は、レーンのタスクにつなぐ。useGroupTargets の before）
 */
export function useGroupBoard({
  projectId,
  groups,
  ungroupedAt,
  newChat,
  beforeMove,
}: {
  projectId: number;
  groups: ChatGroup[];
  ungroupedAt: number;
  newChat: NewChatPlace | null;
  beforeMove?: (chats: readonly Chat[]) => BeforeChange | null;
}) {
  // グループの「…」メニュー（右クリックでも開く）と名前の変更（サイドバーの見出しと同じ）
  const actions = useGroupActions({ newChat });
  // 列をドロップ先にする。チャットはその列のグループへ、グループ・「No Chat Group」の列はその位置へ並べ替える（「No Chat Group」の位置はボードのモデルが読み直す）
  const { reorder, dropProps, dropClass } = useGroupDropTargets(projectId, { groups, ungroupedAt, before: beforeMove });

  return { newChat, actions, reorder, dropProps, dropClass };
}
