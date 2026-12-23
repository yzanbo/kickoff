import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import type { BeforeChange } from "@/features/chat/ui";
import { targetMarkClass, useGroupTargets } from "@/features/chatList/ui";
import type { BoardDropTypes } from "./boardDrops";

/**
 * ボードのグループの落とし先（全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで同じ。扱いはサイドバーと同じ useGroupTargets）。
 * ungroupedAt を渡すと列: グループと「No Chat Group」を並べ替えられ、ほかのプロジェクトのチャット（サイドバーから）も受ける。null ならレーン: チャットを移すだけ。
 * ボードのカードは親のないチャットなので、子チャットは受けない。run は失敗の出し方（省けばお知らせ）
 */
export function useGroupDropTargets(
  projectId: number,
  {
    groups,
    ungroupedAt,
    run,
    before,
  }: { groups: readonly ChatGroup[]; ungroupedAt: number | null; run?: (action: () => Promise<unknown>) => void; before?: (chats: readonly Chat[]) => BeforeChange | null },
) {
  const drop = useGroupTargets<BoardDropTypes>({
    projectId,
    groups,
    ungroupedAt,
    run,
    // アーカイブ済みのカードは確かめて戻してから入れる。ほかのプロジェクトのチャットは列だけ
    handles: { archived: true, foreign: ungroupedAt !== null, child: false },
    // タスクのレーンの中の列: 確かめのあと、レーンのタスクにつないでから移す（useGroupTargets の before）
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
