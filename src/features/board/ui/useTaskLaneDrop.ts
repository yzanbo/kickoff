import type { Chat } from "@shared/chat/types";
import { chatDropLookup, dropChatsOnTask, planTaskDrop, taskDropTargetOf, useTaskTargets, type ChatBucket, type TaskDropTarget } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardDropTypes } from "./boardDrops";

type Lane = ChatBucket<PlacedDraft>;

/**
 * タスクのレーンの中のグループの列へ落としたチャットを、グループを移す前にレーンのタスクにつなぐ・外す（グループの列の beforeMove）。
 * 変えるものがなければ true、落とせない・つなぎ替えをやめた・つなげなかったら false（グループも移さず、セルへのドロップを半分だけにしない）。
 * 見るのは親のないチャットだけ（グループの列は子チャットを移さず、子チャットは親と同じタスクになる。混ざった子チャットでドロップ全体を止めない）
 */
export async function linkBeforeGroupMove(chats: Chat[], target: TaskDropTarget): Promise<boolean> {
  const v = planTaskDrop(chats.filter((c) => c.parent_chat_id === null), target, chatDropLookup);
  if (v.kind === "blocked") return false;
  if (v.kind !== "ok" || v.plan.link.length + v.plan.unlink.length === 0) return true;
  return dropChatsOnTask(v.plan, target);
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
