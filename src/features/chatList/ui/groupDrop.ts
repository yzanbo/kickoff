import type { DragEvent } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import type { BeforeChange } from "@/features/chat/ui";
import { groupSortKeys, moveGroup, saveGroupOrder, UNGROUPED_SORT_ID } from "@/features/groups/ui";
import { dropChatsToGroup } from "./dropActions";
import type { GroupDropHandles } from "./dropPlan";
import type { GroupTargetContext, GroupTargetPlan } from "./dropRuleModel";
import type { DropTypes, KindsOf } from "./dropTargetModel";
import { useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
import { GROUP_DRAG_TYPE, type DraftRef } from "./drag";
import { runWithAlert, type RunGroupAction } from "./useGroupActions";

/** グループの落とし先の判断に要る値と計画（画面の種類の表で、グループと No Chat Group の種類がこの形） */
interface GroupTarget {
  context: GroupTargetContext;
  plan: GroupTargetPlan;
}

/**
 * グループ（とグループなし）を、受け手（useDropReceiver）の落とし先にする（サイドバー・全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで共通）。
 * 運んだチャット（選んでいた複数も）の扱いは判断の表の groupRule（planGroupDrop。handles はこの落とし先が受けるもの）で決め、落としたらそのグループへ移す
 * （dropChatsToGroup）。送る前の新しいチャット（下書き。同じプロジェクトのものだけ）は onDraft を渡したときだけ受ける。
 * グループの見出しと「No Chat Group」の見出しは、ドラッグでその位置へ並べ替えて保存する（上から下へは相手の後ろ・下から上へは前。saveGroupOrder）。
 * before は外側の落とし先の変更と 1 つにするとき（ボードのタスクのレーンの中のグループの列）: 運んだチャットから、確かめのあと・移す前に呼ぶもの
 * （レーンのタスクにつなぐ。dropChatsToGroup の before）を作る。null（外側に落とせない）なら、何も聞かずにやめる。
 * run は失敗の出し方（移す・並べ替え・before のどれも。省けばお知らせのダイアログ）。
 * dropProps(groupId) を落とし先の要素に、markOf(groupId) で印を読む（hook の持ち主が描く）。T は画面の種類の表（kinds はその表のグループの形の種類だけ）
 */
export function useGroupTargets<T extends DropTypes<T>>({
  projectId,
  groups,
  ungroupedAt,
  onDraft,
  run = runWithAlert,
  handles,
  before,
  kinds,
}: {
  projectId: number;
  groups: readonly ChatGroup[];
  /** グループの並びの中の「No Chat Group」の位置（前にあるグループの数）。null（ボードのレーン）なら、グループを並べ替えない */
  ungroupedAt: number | null;
  onDraft?: (draft: DraftRef, groupId: number | null) => void;
  run?: RunGroupAction;
  handles: GroupDropHandles;
  before?: (chats: readonly Chat[]) => BeforeChange | null;
  /** 画面の種類の表の、グループと No Chat Group の種類の名前（ボードは No Chat Group もグループと同じ種類） */
  kinds: { group: KindsOf<T, GroupTarget>; ungrouped: KindsOf<T, GroupTarget> };
}) {
  const groupIds = groups.map((g) => g.id);
  const reorder = useReorder({
    keys: ungroupedAt === null ? [] : groupSortKeys(groupIds, ungroupedAt),
    type: GROUP_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      const move = ungroupedAt === null ? null : moveGroup(groupIds, ungroupedAt, from, to, side);
      if (move) run(() => saveGroupOrder(projectId, move), "チャットのグループを並べ替えられませんでした");
    },
  });
  const targets = useTargetProps<Record<KindsOf<T, GroupTarget>, GroupTarget>>();
  const markOf = useTargetMarks(targets.uid);
  const dropped =
    (groupId: number | null): TargetRun<GroupTargetPlan> =>
    (plan, note, dragged) => {
      if (plan.kind === "draft") return void (plan.draft && onDraft?.(plan.draft, groupId));
      const outer = before?.(dragged.kind === "chats" ? dragged.chats : []);
      if (outer === null) return;
      run(() => dropChatsToGroup(plan.plan, { projectId, groupId, groups, note, before: outer }), "グループを移せませんでした");
    };
  return {
    reorder,
    dropProps: (groupId: number | null) => {
      const key = groupId ?? UNGROUPED_SORT_ID;
      return {
        onDragOver: (e: DragEvent) => void reorder.over(e, key),
        onDragLeave: (e: DragEvent) => reorder.leave(e, key),
        onDrop: (e: DragEvent) => void reorder.drop(e, key),
        ...targets.propsFor(groupId === null ? kinds.ungrouped : kinds.group, groupId ?? "none", { projectId, groupId, handles, draft: onDraft !== undefined }, dropped(groupId)),
      };
    },
    /** 落とし先の印（groupId のグループ。null はグループなし） */
    markOf: (groupId: number | null) => markOf(groupId ?? "none"),
  };
}
