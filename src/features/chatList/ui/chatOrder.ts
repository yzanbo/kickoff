import { useCallback, useMemo } from "react";
import type { Chat } from "@shared/chat/types";
import { chatsApi, addChats } from "@/features/chat/ui";
import { useVisibleProjects } from "@/features/projects/ui";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import type { BucketOptions, ChatBucket, DraftTarget } from "./buckets";
import { arrangeBuckets, chatListOptions, chatListOrder, type ChatListOrder, type UngroupedPlace } from "./bucketOrderModel";
import { canMoveTogether, insertNear } from "./manualOrder";
import { useChatBuckets } from "./useChatBuckets";
import { useChatLayout } from "./chatLayout";

/**
 * サイドバーと同じまとまりの並び: まとめ方・並び順（useChatLayout）から chatListOptions で分け、arrangeBuckets で並べ直す。
 * サイドバーの描く行（絞り込んだチャットと No Group の置き場所 place）と、写す所（useChatOrder。絞り込まないチャットで place なし）が、同じ決まりを
 * 入力だけ替えて呼ぶ。project がなければ全プロジェクトで、サイドバーのプロジェクトの並びで分ける。下書きの型（D）は呼び手が決める。
 * idle の間は一覧（グループ・作業場所・タスク）を読みに行かず、読んである一覧で分ける（useChatBuckets）
 */
export function useChatListBuckets<D extends DraftTarget = DraftTarget>(
  chats: readonly Chat[],
  o: { project: number | undefined; drafts?: readonly D[]; keepEmpty?: BucketOptions<D>["keepEmpty"]; place?: UngroupedPlace; idle: boolean },
): readonly ChatBucket<D>[] {
  const { grouping, order } = useChatLayout();
  const { visible } = useVisibleProjects();
  const options = chatListOptions(grouping, order);
  const buckets = useChatBuckets<D>(chats, {
    ...options,
    by: o.project === undefined ? ["project", ...options.by] : options.by,
    project: o.project,
    projects: o.project === undefined ? visible : undefined,
    drafts: o.drafts,
    keepEmpty: o.keepEmpty,
    idle: o.idle,
  });
  // No Group の置き場所は、値が変わったときだけ並べ直す（グループの ID の並びを描くたびに作って渡されても、同じなら前の並びを使う）
  const placeKey = o.place ? JSON.stringify(o.place) : null;
  const place = useMemo(() => (placeKey === null ? undefined : (JSON.parse(placeKey) as UngroupedPlace)), [placeKey]);
  return useMemo(() => arrangeBuckets(buckets, place), [buckets, place]);
}

/**
 * サイドバーの並びを写す所（パネルの一覧のペインのチャットのタブ・サイドバーの行の並べ替えで保存する並び・下書きの置き場）の並び。
 * サイドバーと同じまとまりの並び（useChatListBuckets）を、絞り込まないチャットで作り、No Group の置き場所は渡さない（No Group はいつもグループの
 * いちばん下。手動の並べ替えはプロジェクトのすべてのチャットの並びを保存するので、絞り込みにも No Group の位置にも左右されない並びにする）
 */
export function useChatOrder(chats: readonly Chat[], project: number | undefined, enabled: boolean): ChatListOrder {
  const buckets = useChatListBuckets(chats, { project, idle: !enabled });
  return useMemo(() => chatListOrder(buckets, project === undefined), [buckets, project]);
}

/**
 * ドラッグでチャットを並べ替える（サイドバーの行・パネルの一覧のペインのチャットのタブ）。並べられるのは、同じ範囲
 * （同じグループ・作業場所・固定・アーカイブ済みの中。order.scope）のチャットどうしだけ。落とすと、いま見えているサイドバーの並びのまま
 * 動かしたものだけを動かし、その並び全体を手動の並びとして保存して（chatsApi.reorderChats。プロジェクトの中の 1 つの並び）、並び順を手動に切り替える
 * （最近順・状態順のときも。プロジェクトの並べ替えと同じ）。応答のチャットはすぐ一覧に入れ、知らせを待たずにそろえる
 */
export function useManualChatReorder(order: ChatListOrder) {
  const { order: current, setOrder } = useChatLayout();
  /** moved（選んでいた複数も）を target の側へ動かせるか（同じ範囲のチャットどうしか） */
  const canMove = useCallback((moved: number | readonly number[], target: number) => canMoveTogether(order.scope, [moved].flat(), target), [order]);
  /** 落としても並びが変わるか（変わらない所には入る位置の線を出さない） */
  const changes = (moved: readonly number[], target: number, side: "before" | "after") => moveInList(order.ids, moved, target, side) !== null;
  /** moved（選んでいた複数なら、いまの並びの順のまま続けて）を target の前後へ動かす */
  const move = useCallback(
    (projectId: number, moved: number | readonly number[], target: number, side: "before" | "after") => {
      if (!canMove(moved, target)) return;
      const next = moveInList(order.ids, moved, target, side);
      if (!next) return;
      if (current !== "manual") setOrder("manual");
      void chatsApi.reorderChats(projectId, next).then(addChats);
    },
    [canMove, order, current, setOrder],
  );
  /** 一覧になかったチャット（親から外したばかりの子チャット）を target の前後へ入れて保存する（並び順は手動に切り替える） */
  const insert = useCallback(
    (projectId: number, moved: number, target: number, side: "before" | "after") => {
      const next = insertNear(order.ids, moved, target, side);
      if (!next) return;
      if (current !== "manual") setOrder("manual");
      void chatsApi.reorderChats(projectId, next).then(addChats);
    },
    [order, current, setOrder],
  );
  return { canMove, changes, move, insert };
}
