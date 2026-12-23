import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { useChats, type BeforeChange } from "@/features/chat/ui";
import { useGroupActions } from "@/features/chatList/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useGroupDropTargets } from "./useGroupDropTargets";

export type GroupBoardState = ReturnType<typeof useGroupBoard>;

/**
 * グループの列（全プロジェクトのボードの列: グループ。ProjectGroupColumns）の状態と操作: そのグループに新しいチャットを作る・グループの名前を変える・削除する（「…」メニュー）、
 * 列へのドロップ（チャットを移す・ほかのプロジェクトのチャットは確かめてから移す・列を並べ替える）、失敗の文。絞り込み・検索・表示は全プロジェクトのボードのもの。
 * 「No Chat Group」もグループと同じく見出しのドラッグで並べ替え、位置をプロジェクトごとに覚える（groupsSettings.ungroupedAt。ボードとリスト・サイドバーで共通）。
 * ungroupedAt: いまの No Chat Group の位置（ボードのモデルが覚えた値から決めたもの。前にあるグループの数）。
 * beforeMove: 運んだチャットから、グループを移す前に呼ぶものを作る（タスクのレーンの中の列は、レーンのタスクにつなぐ。useGroupTargets の before）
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
  beforeMove?: (chats: readonly Chat[]) => BeforeChange | null;
}) {
  const { error, guard } = useAction();
  // 失敗は、お知らせでなく最後の列の隣に理由の文だけを出す（ProjectGroupColumns）
  const run = (action: () => Promise<unknown>) => void guard(action);
  // チャットの一覧を読み込めなかった理由（操作の失敗がなければ出す）
  const { error: loadError } = useChats({ projectId });

  // グループの「…」メニュー（右クリックでも開く）と名前の変更（サイドバーの見出しと同じ）
  const actions = useGroupActions({ run });
  // 列をドロップ先にする。チャットはその列のグループへ、グループ・「No Chat Group」の列はその位置へ並べ替える（「No Chat Group」の位置はボードのモデルが読み直す）
  const { reorder, dropProps, dropClass } = useGroupDropTargets(projectId, { groups, ungroupedAt, run, before: beforeMove });

  return {
    projectId,
    actions,
    /** 操作の失敗（なければチャットの一覧を読み込めなかった理由） */
    error: error ?? loadError,
    reorder,
    dropProps,
    dropClass,
    /** グループの並びの中の「No Chat Group」の位置（前にあるグループの数） */
    ungroupedAt,
  };
}
