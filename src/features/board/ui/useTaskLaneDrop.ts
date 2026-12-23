import type { Chat } from "@shared/chat/types";
import type { BeforeChange } from "@/features/chat/ui";
import { chatDropLookup, dropChatsOnTask, planTaskDrop, taskDropTargetOf, useTaskTargets, type ChatBucket, type TaskDropTarget } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardDropTypes } from "./boardDrops";

type Lane = ChatBucket<PlacedDraft>;

/**
 * タスクのレーンの中のグループの列へ落としたチャットを、レーンのタスクにつなぐ・外すもの（グループの列の beforeMove。グループを移す確かめのあと・移す前に呼ばれる。
 * つなぎ替えをやめた・1 件もつなげなかった（外せなかった）ら false で、グループも移さない）。レーンに落とせないものなら null（何も聞かずにやめる。理由は運んでいる間に出ている）。
 * 見るのは親のないチャットだけ（グループの列は子チャットを移さず、子チャットは親と同じタスクになる。混ざった子チャットでドロップ全体を止めない）
 */
export function linkBeforeGroupMove(chats: readonly Chat[], target: TaskDropTarget): BeforeChange | null {
  const v = planTaskDrop(chats.filter((c) => c.parent_chat_id === null), target, chatDropLookup);
  if (v.kind === "blocked") return null;
  if (v.kind !== "ok" || v.plan.link.length + v.plan.unlink.length === 0) return () => Promise.resolve(true);
  return () => dropChatsOnTask(v.plan, target);
}

/**
 * プロジェクトのボードのレーン: タスクで、カードをタスクのレーンへドラッグして落とすと、そのタスクにつなぐ（ほかのタスクのものは確かめてつなぎ替える）。
 * 「タスクなし」のレーンへ落とすと外す（確かめない）。ほかのレーンは落とし先にしない。扱いはサイドバーのタスク別の見出しと同じ useTaskTargets（ボードの受け手の落とし先）。
 * enabled でなければ何も付けない。laneProps は BoardLanes のレーンの要素に付ける（重ねている間は .drop-target、落とせなければ .drop-blocked）
 */
export function useTaskLaneDrop(projectId: number | undefined, enabled: boolean): { laneProps?: (lane: Lane) => Record<string, unknown> } {
  const drop = useTaskTargets<BoardDropTypes>("taskLane");
  if (!enabled || projectId === undefined) return {};
  return {
    laneProps: (lane) => {
      const target = taskDropTargetOf(lane);
      return target ? { ...drop.propsFor(lane.key, target), className: drop.classFor(lane.key) } : {};
    },
  };
}
