import type { DragEvent } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { alert } from "@/foundation/ui/kit/ask";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import type { DropSide } from "@/foundation/ui/lib/moveInList";
import { knownParentOf, type BeforeChange } from "@/features/chat/ui";
import { groupSortKeys, moveGroup, runWithAlert, saveGroupOrder, UNGROUPED_SORT_ID } from "@/features/groups/ui";
import { dropChatsToGroup } from "./dropActions";
import { leaveOut, type GroupDropHandles } from "./dropPlan";
import { GROUP_REFUSED, type GroupTargetContext, type GroupTargetPlan } from "./dropRuleModel";
import type { DropTypes, KindsOf } from "./dropTargetModel";
import { useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
import { GROUP_DRAG_TYPE, type DraftRef } from "./drag";

/** グループの落とし先の判断に要る値と計画（画面の種類の表で、グループと No Chat Group の種類がこの形） */
interface GroupTarget {
  context: GroupTargetContext;
  plan: GroupTargetPlan;
}

/** 落とした先のプロジェクトのグループと、落としたものの渡し先（意味は useGroupTargets の引数と同じ） */
interface GroupDropDeps {
  projectId: number;
  groups: readonly ChatGroup[];
  onDraft?: (draft: DraftRef, groupId: number | null) => void;
  before?: (chats: readonly Chat[]) => BeforeChange | null;
}

/**
 * グループ（null はグループなし）へ落としたときの動き: 下書きは onDraft へ渡し、チャットは before のあとに移す（before を作れなければ、何も聞かずにやめる）。
 * 外側に落とせないものが混ざっていたら（1 件ずつ before を作って見る）、それはグループも移さない。ほかのプロジェクトから移したものは、移したあとに before を作り直して呼ぶ。
 * ほかのウィンドウから運んだときは、運んでいる間に出せなかった文（unseen）を知らせる: before を作れずにやめる理由と、除いたもの（外側の知らせがあれば、
 * このウィンドウで運んだときと同じくそちら）
 */
export const groupDropRun =
  (groupId: number | null, { projectId, groups, onDraft, before }: GroupDropDeps): TargetRun<GroupTargetPlan> =>
  (plan, note, dragged, unseen) => {
    if (plan.kind === "draft") return void (plan.draft && onDraft?.(plan.draft, groupId));
    const chats = dragged.kind === "chats" ? dragged.chats : [];
    const outer = before?.(chats);
    if (outer === null) return void (unseen && alert(GROUP_REFUSED, unseen.text));
    const left = new Set(chats.filter((c) => before?.([c]) === null).map((c) => c.id));
    const after = before && (async (moved: readonly Chat[]) => before(moved)?.());
    const to = { projectId, groupId, groups, note: unseen?.tone === "note" ? unseen.text : note, noteUnseen: !dragged.local, before: outer, after };
    runWithAlert(() => dropChatsToGroup(leaveOut(plan.plan, left, knownParentOf), to), "グループを移せませんでした");
  };

/** 見出し from を相手 to の side の側へ運んだときの動き: 並びと「No Chat Group」の位置を保存する（ungroupedAt が null か、動かないなら何もしない） */
export const groupMoveRun =
  ({ projectId, groupIds, ungroupedAt }: { projectId: number; groupIds: readonly number[]; ungroupedAt: number | null }) =>
  (from: number, to: number, side: DropSide): void => {
    const move = ungroupedAt === null ? null : moveGroup(groupIds, ungroupedAt, from, to, side);
    if (move) saveGroupOrder(projectId, move);
  };

/**
 * グループ（とグループなし）を、受け手（useDropReceiver）の落とし先にする（サイドバー・全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで共通）。
 * 運んだチャット（選んでいた複数も）の扱いは判断の表の groupRule（planGroupDrop。handles はこの落とし先が受けるもの）で決め、落としたらそのグループへ移す
 * （dropChatsToGroup）。送る前の新しいチャット（下書き。同じプロジェクトのものだけ）は onDraft を渡したときだけ受ける。
 * グループの見出しと「No Chat Group」の見出しは、ドラッグでその位置へ並べ替えて保存する（上から下へは相手の後ろ・下から上へは前。saveGroupOrder）。
 * before は外側の落とし先の変更と 1 つにするとき（ボードのタスクのレーンの中のグループの列）: 運んだチャットから、確かめのあと・移す前に呼ぶもの
 * （レーンのタスクにつなぐ。dropChatsToGroup の before。ほかのプロジェクトのものは、移したあとに、移したものから作って呼ぶ）を作る。null（外側に落とせない）なら、何も聞かずにやめる（ほかのウィンドウから運んだときだけ、理由を知らせる）。
 * 失敗（移す・並べ替え・before のどれも）は、お知らせのダイアログで知らせる。
 * dropProps(groupId) を落とし先の要素に、markOf(groupId) で印を読む（hook の持ち主が描く）。T は画面の種類の表（kinds はその表のグループの形の種類だけ）
 */
export function useGroupTargets<T extends DropTypes<T>>({
  projectId,
  groups,
  ungroupedAt,
  onDraft,
  handles,
  before,
  kinds,
}: {
  projectId: number;
  groups: readonly ChatGroup[];
  /** グループの並びの中の「No Chat Group」の位置（前にあるグループの数）。null（ボードのレーン）なら、グループを並べ替えない */
  ungroupedAt: number | null;
  onDraft?: GroupDropDeps["onDraft"];
  handles: GroupDropHandles;
  before?: GroupDropDeps["before"];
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
    onMove: groupMoveRun({ projectId, groupIds, ungroupedAt }),
  });
  const targets = useTargetProps<Record<KindsOf<T, GroupTarget>, GroupTarget>>();
  const markOf = useTargetMarks(targets.uid);
  return {
    reorder,
    dropProps: (groupId: number | null) => {
      const key = groupId ?? UNGROUPED_SORT_ID;
      return {
        onDragOver: (e: DragEvent) => void reorder.over(e, key),
        onDragLeave: (e: DragEvent) => reorder.leave(e, key),
        onDrop: (e: DragEvent) => void reorder.drop(e, key),
        ...targets.propsFor(
          groupId === null ? kinds.ungrouped : kinds.group,
          groupId ?? "none",
          { projectId, groupId, handles, draft: onDraft !== undefined },
          groupDropRun(groupId, { projectId, groups, onDraft, before }),
        ),
      };
    },
    /** 落とし先の印（groupId のグループ。null はグループなし） */
    markOf: (groupId: number | null) => markOf(groupId ?? "none"),
  };
}
