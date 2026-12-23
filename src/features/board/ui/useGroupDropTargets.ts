import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { groupsApi } from "@/features/groups/ui";
import { dropChatsToGroup, targetMarkClass, useGroupTargets } from "@/features/chatList/ui";
import { useProjects } from "@/features/projects/ui";
import type { BoardDropTypes } from "./boardDrops";

/** 落としたあとの操作を流す（失敗の出し方は呼ぶ側。列は列の上の文、レーンはお知らせ） */
type Run = (task: () => Promise<unknown>, failed: string) => void;

/**
 * ボードのグループの落とし先（全プロジェクトのボードのグループの列 columns・プロジェクトのボードのレーン lanes で同じ）。
 * チャット（選んでいた複数も。サイドバーと同じ planGroupDrop の決まり）はそのグループへ移し（アーカイブ済みは確かめて戻してから）、グループの見出しはその位置へ並べ替える（グループの並びは DB）。
 * 列だけ: 「No Chat Group」も並べ替え（位置 ungroupedAt は画面に覚える。変わった方だけ書く）、ほかのプロジェクトのチャット（サイドバーから）は確かめてからこのプロジェクトへ移して落とした列のグループへ入れる（作業中なら落とせない）。
 * ボードのカードは親のないチャットなので、子チャットは受けない
 */
export function useGroupDropTargets(
  projectId: number,
  mode: "columns" | "lanes",
  {
    groups,
    ungroupedAt,
    setUngroupedAt,
    run,
    before,
  }: { groups: readonly ChatGroup[]; ungroupedAt?: number; setUngroupedAt?: (at: number) => void; run: Run; before?: (chats: Chat[]) => Promise<boolean> },
) {
  const { projectName } = useProjects();
  const columns = mode === "columns";
  const drop = useGroupTargets<BoardDropTypes>({
    projectId,
    groups,
    ungroupedAt: columns ? ungroupedAt : undefined,
    onReorder: (ids, at) => {
      if (at !== undefined && at !== ungroupedAt) setUngroupedAt?.(at);
      if (ids.some((id, i) => id !== groups[i]?.id)) run(() => groupsApi.reorderGroups(projectId, ids), "グループを並べ替えられませんでした");
    },
    on: {
      chats: (plan, groupId, note) =>
        run(() => dropChatsToGroup(plan, { project: { id: projectId, name: projectName(projectId) }, groupId, groups, note }), "グループを移せませんでした"),
    },
    // アーカイブ済みのカードは確かめて戻してから入れる。ほかのプロジェクトのチャットは列だけ
    handles: { archived: true, foreign: columns, child: false },
    // タスクのレーンの中の列: レーンのタスクにつないでから移す（useGroupTargets の before）
    before,
    // 「No Chat Group」の列・レーンも、ボードの判断の表ではグループと同じ種類
    kinds: { group: "group", ungrouped: "group" },
  });
  return {
    reorder: drop.reorder,
    dropProps: drop.dropProps,
    /** 列・レーンの落とし先の見た目（重ねている間。落とせないときは赤） */
    dropClass: (groupId: number | null) => targetMarkClass(drop.markOf(groupId)),
  };
}
