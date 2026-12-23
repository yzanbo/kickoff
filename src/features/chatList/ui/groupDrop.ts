import type { DragEvent } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { UNGROUPED_SORT_ID } from "@/features/groups/ui";
import type { GroupDropHandles, GroupDropPlan } from "./dropPlan";
import type { GroupTargetContext, GroupTargetPlan } from "./dropRuleModel";
import type { DropTypes, KindsOf } from "./dropTargetModel";
import { useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
import { GROUP_DRAG_TYPE, type DraftRef } from "./drag";

/** 落とした物の扱い（groupId は落とした先のグループ。null はグループなし） */
export interface GroupDropHandlers {
  /** 運んだチャット（扱うものは planGroupDrop が決める。note は除いたものの知らせ） */
  chats(plan: GroupDropPlan<Chat>, groupId: number | null, note: string | null): void;
  /** 送る前の新しいチャット（下書き。同じプロジェクトのものだけ。なければ受けない） */
  draft?(draft: DraftRef, groupId: number | null): void;
}

/**
 * グループの見出しのドラッグでの並べ替え（上から下へは相手の後ろ・下から上へは前）。ungroupedAt（グループの並びの中の「No Chat Group」の位置）を渡すと、
 * 「No Chat Group」も並べ替えの並びに入れ（ID は UNGROUPED_SORT_ID）、onReorder にグループの並びと動かしたあとの「No Chat Group」の位置を渡す。
 * dropProps(groupId) を落とし先の要素に付ける（グループの並べ替えのドラッグだけを受ける）
 */
function useGroupReorder({ groups, ungroupedAt, onReorder }: { groups: readonly ChatGroup[]; ungroupedAt?: number; onReorder: (ids: number[], ungroupedAt?: number) => void }) {
  const sortable = ungroupedAt !== undefined;
  const ids = groups.map((g) => g.id);
  if (sortable) ids.splice(Math.min(Math.max(ungroupedAt, 0), ids.length), 0, UNGROUPED_SORT_ID);
  const reorder = useReorder({
    keys: ids,
    type: GROUP_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      const next = moveInList(ids, from, to, side);
      if (!next) return;
      if (sortable) onReorder(next.filter((id) => id !== UNGROUPED_SORT_ID), next.indexOf(UNGROUPED_SORT_ID));
      else onReorder(next);
    },
  });
  /** 並べ替えの並びの中の ID（「No Chat Group」は並べ替えるときだけ UNGROUPED_SORT_ID） */
  const sortId = (groupId: number | null) => groupId ?? (sortable ? UNGROUPED_SORT_ID : null);
  return {
    reorder,
    sortId,
    dropProps: (groupId: number | null) => ({
      onDragOver: (e: DragEvent) => void reorder.over(e, sortId(groupId)),
      onDragLeave: (e: DragEvent) => reorder.leave(e, sortId(groupId)),
      onDrop: (e: DragEvent) => void reorder.drop(e, sortId(groupId)),
    }),
  };
}

/** グループの落とし先の判断に要る値と計画（画面の種類の表で、グループと No Chat Group の種類がこの形） */
interface GroupTarget {
  context: GroupTargetContext;
  plan: GroupTargetPlan;
}

/**
 * グループ（とグループなし）を、受け手（useDropReceiver）の落とし先にする（サイドバー・全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで共通）。
 * 運んだチャット（選んでいた複数も）の扱いは判断の表の groupRule（planGroupDrop。handles はこの落とし先が受けるもの）で決め、落としたら on.chats に渡す。
 * 下書きは on.draft を渡したときだけ受ける。グループの見出しはその位置へ並べ替える（useGroupReorder）。
 * before を渡すと、グループを移すチャットはまず before に渡し、true のときだけ移す（外側の落とし先の変更と 1 つにする: ボードのタスクのレーンの中のグループの列は、
 * レーンのタスクにつないでから移し、つなぎ替えをやめたらどちらも変えない）。dropProps(groupId) を落とし先の要素に、markOf(groupId) で印を読む（hook の持ち主が描く）。
 * T は画面の種類の表（kinds はその表のグループの形の種類だけ）
 */
export function useGroupTargets<T extends DropTypes<T>>({
  projectId,
  groups,
  ungroupedAt,
  onReorder,
  on,
  handles,
  before,
  kinds,
}: {
  projectId: number;
  groups: readonly ChatGroup[];
  ungroupedAt?: number;
  onReorder: (ids: number[], ungroupedAt?: number) => void;
  on: GroupDropHandlers;
  handles: GroupDropHandles;
  before?: (chats: Chat[]) => Promise<boolean>;
  /** 画面の種類の表の、グループと No Chat Group の種類の名前（ボードは No Chat Group もグループと同じ種類） */
  kinds: { group: KindsOf<T, GroupTarget>; ungrouped: KindsOf<T, GroupTarget> };
}) {
  const { reorder, dropProps } = useGroupReorder({ groups, ungroupedAt, onReorder });
  const targets = useTargetProps<Record<KindsOf<T, GroupTarget>, GroupTarget>>();
  const markOf = useTargetMarks(targets.uid);
  const run =
    (groupId: number | null): TargetRun<GroupTargetPlan> =>
    (plan, note, dragged) => {
      if (plan.kind === "draft") return void (plan.draft && on.draft?.(plan.draft, groupId));
      if (!before) return on.chats(plan.plan, groupId, note);
      void before([...(dragged.kind === "chats" ? dragged.chats : [])]).then((go) => {
        if (go) on.chats(plan.plan, groupId, note);
      });
    };
  return {
    reorder,
    dropProps: (groupId: number | null) => ({
      ...dropProps(groupId),
      ...targets.propsFor(groupId === null ? kinds.ungrouped : kinds.group, groupId ?? "none", { projectId, groupId, handles, draft: on.draft !== undefined }, run(groupId)),
    }),
    /** 落とし先の印（groupId のグループ。null はグループなし） */
    markOf: (groupId: number | null) => markOf(groupId ?? "none"),
  };
}
