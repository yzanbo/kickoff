import type { DragEvent } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { showDropHint } from "@/foundation/ui/kit/DropHint";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { useOverMark } from "@/foundation/ui/kit/drag/overMarks";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { UNGROUPED_SORT_ID } from "@/features/groups/ui";
import { acceptsDraftDrop, planGroupDrop, type DropVerdict, type GroupDropHandles, type GroupDropPlan } from "./dropPlan";
import type { GroupTargetContext, GroupTargetPlan } from "./dropRuleModel";
import { useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
import { chatDropLookup } from "./dropActions";
import { CHAT_DRAG, DRAFT_DRAG, draggedChats, GROUP_DRAG_TYPE, type DraftRef } from "./drag";

/** 落とした物の扱い（groupId は落とした先のグループ。null はグループなし） */
export interface GroupDropHandlers {
  /** 運んだチャット（扱うものは planGroupDrop が決める。note は除いたものの知らせ） */
  chats(plan: GroupDropPlan<Chat>, groupId: number | null, note: string | null): void;
  /** 送る前の新しいチャット（下書き。同じプロジェクトのものだけ。なければ受けない） */
  draft?(draft: DraftRef, groupId: number | null): void;
}

/**
 * グループ（とグループなし）を落とし先にする（サイドバー・全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで共通）。
 * 運んだチャット（選んでいた複数も）の扱いは planGroupDrop で決め（handles はこの落とし先が受けるもの）、on.chats に渡す。落とせないときは赤い枠と
 * カーソルの横の理由、一部を扱わないときはその知らせをドラッグ中から出す。グループの見出しはその位置へ並べ替える（上から下へは相手の後ろ・下から上へは前）。
 * ungroupedAt（グループの並びの中の「No Group」の位置）を渡すと、「No Group」も並べ替えの並びに入れ（ID は UNGROUPED_SORT_ID）、
 * onReorder にグループの並びと動かしたあとの「No Group」の位置を渡す。
 * before を渡すと、グループを移すチャットはまず before に渡し、true のときだけ移す（外側の落とし先の変更と 1 つにする: ボードのタスクのレーンの中のグループの列は、
 * レーンのタスクにつないでから移し、つなぎ替えをやめたらどちらも変えない）。そのドロップは外側へ渡さない
 */
export function useGroupDrop({
  projectId,
  groups,
  ungroupedAt,
  onReorder,
  on,
  handles,
  before,
}: {
  projectId: number;
  groups: readonly ChatGroup[];
  ungroupedAt?: number;
  onReorder: (ids: number[], ungroupedAt?: number) => void;
  on: GroupDropHandlers;
  handles: GroupDropHandles;
  before?: (chats: Chat[]) => Promise<boolean>;
}) {
  const { reorder, sortId } = useGroupReorder({ groups, ungroupedAt, onReorder });
  /**
   * ドラッグ中のチャットを重ねている先（key はグループの ID / "none" はグループなし、detail はいまは落とせない理由。なければ null）。
   * いまの dragover で受けたときだけ（中の行（並べ替え・子にする行）が受けて stopPropagation したら消える）
   */
  const { mark, put, clear } = useOverMark<number | "none", string | null>();
  const planOf = (chats: Chat[], groupId: number | null) => planGroupDrop(chats, { projectId, groupId, handles }, chatDropLookup);
  /**
   * ドラッグ中の物の扱い（チャットでも下書きでもなければ null。下書きは ok か pass）。ほかのウィンドウから運んでいる間は中身を読めないので、
   * チャットは落とせることにして、落としたときに読んで決める
   */
  const verdictOver = (e: DragEvent, groupId: number | null): DropVerdict<GroupDropPlan<Chat> | null> | null => {
    if (CHAT_DRAG.isIn(e)) return planOf(draggedChats(CHAT_DRAG.current() ?? []), groupId);
    if (!DRAFT_DRAG.isIn(e)) return null;
    return on.draft && acceptsDraftDrop(DRAFT_DRAG.current()?.projectId, projectId) ? { kind: "ok", plan: null, note: null } : { kind: "pass" };
  };
  /** ほかのプロジェクトのチャット・落とせないものは、ここで受けて外側（プロジェクトのまとまり）へ渡さない */
  const keeps = (v: DropVerdict<GroupDropPlan<Chat> | null>) => v.kind === "blocked" || (v.kind === "ok" && (v.plan?.foreign.length ?? 0) > 0);

  const dropProps = (groupId: number | null) => ({
    onDragOver: (e: DragEvent) => {
      if (reorder.over(e, sortId(groupId))) return;
      const v = verdictOver(e, groupId);
      if (!v || v.kind === "pass" || v.kind === "ignore") return;
      if (keeps(v)) e.stopPropagation();
      const reason = v.kind === "blocked" ? v.reason : null;
      put(e, groupId ?? "none", reason);
      if (reason) return showDropHint(reason, e.clientX, e.clientY);
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (v.kind === "ok" && v.note) showDropHint(v.note, e.clientX, e.clientY, "note");
    },
    onDragLeave: (e: DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      clear(groupId ?? "none");
      reorder.leave(e, sortId(groupId));
    },
    onDrop: (e: DragEvent) => {
      clear();
      if (reorder.drop(e, sortId(groupId))) return;
      e.preventDefault();
      if (!CHAT_DRAG.isIn(e)) {
        const draft = DRAFT_DRAG.read(e);
        if (draft && acceptsDraftDrop(draft.projectId, projectId)) on.draft?.(draft, groupId);
        return;
      }
      const chats = draggedChats(CHAT_DRAG.read(e) ?? []);
      const v = planOf(chats, groupId);
      if (v.kind === "ok" && before) {
        e.stopPropagation();
        void before(chats).then((go) => {
          if (go) on.chats(v.plan, groupId, v.note);
        });
        return;
      }
      if (keeps(v)) e.stopPropagation();
      if (v.kind === "ok") on.chats(v.plan, groupId, v.note);
    },
  });

  return { reorder, over: mark?.key, blocked: mark?.detail ?? null, dropProps };
}

/**
 * グループの見出しのドラッグでの並べ替え（上から下へは相手の後ろ・下から上へは前）。ungroupedAt（グループの並びの中の「No Group」の位置）を渡すと、
 * 「No Group」も並べ替えの並びに入れ（ID は UNGROUPED_SORT_ID）、onReorder にグループの並びと動かしたあとの「No Group」の位置を渡す。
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
  /** 並べ替えの並びの中の ID（「No Group」は並べ替えるときだけ UNGROUPED_SORT_ID） */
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

/** グループの落とし先の種類（画面の種類の表のうち、グループと No Group の種類の名前。ボードは No Group もグループと同じ種類） */
type GroupKinds<G extends string, U extends string> = Record<G | U, { context: GroupTargetContext; plan: GroupTargetPlan }>;

/**
 * グループ（とグループなし）を、受け手（useDropReceiver）の落とし先にする（サイドバー・全プロジェクトのボードのグループの列・プロジェクトのボードのレーンで共通）。
 * 運んだチャット（選んでいた複数も）の扱いは判断の表の groupRule（planGroupDrop。handles はこの落とし先が受けるもの）で決め、落としたら on.chats に渡す。
 * 下書きは on.draft を渡したときだけ受ける。グループの見出しはその位置へ並べ替える（useGroupReorder）。
 * before を渡すと、グループを移すチャットはまず before に渡し、true のときだけ移す（外側の落とし先の変更と 1 つにする: ボードのタスクのレーンの中のグループの列は、
 * レーンのタスクにつないでから移し、つなぎ替えをやめたらどちらも変えない）。dropProps(groupId) を落とし先の要素に、markOf(groupId) で印を読む（hook の持ち主が描く）
 */
export function useGroupTargets<G extends string, U extends string>({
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
  /** 画面の種類の表の、グループと No Group の種類の名前 */
  kinds: { group: G; ungrouped: U };
}) {
  const { reorder, dropProps } = useGroupReorder({ groups, ungroupedAt, onReorder });
  const targets = useTargetProps<GroupKinds<G, U>>();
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
