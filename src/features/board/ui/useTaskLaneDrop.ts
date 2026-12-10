import type { Chat } from "@shared/chat/types";
import { chatDropLookup, dropChatsOnTask, planTaskDrop, useChatDropTargets, type ChatBucket, type TaskDropPlan, type TaskDropTarget } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";

type Lane = ChatBucket<PlacedDraft>;

/** レーンのつなぐ先（タスクのレーンはそのタスク、「タスクなし」は外す。ほかのレーンは落とし先にしない） */
export function laneTaskTarget(projectId: number, lane: Lane): TaskDropTarget | undefined {
  if (lane.kind === "task" && lane.task) return { projectId, task: lane.task };
  return lane.kind === "untasked" ? { projectId, task: null } : undefined;
}

/**
 * タスクのレーンの中のグループの列へ落としたチャットを、グループを移す前にレーンのタスクにつなぐ・外す（グループの列の beforeMove）。
 * 変えるものがなければ true、落とせない・つなぎ替えをやめた・つなげなかったら false（グループも移さず、セルへのドロップを半分だけにしない）
 */
export async function linkBeforeGroupMove(chats: Chat[], target: TaskDropTarget): Promise<boolean> {
  const v = planTaskDrop(chats, target, chatDropLookup);
  if (v.kind === "blocked") return false;
  if (v.kind !== "ok" || v.plan.link.length + v.plan.unlink.length === 0) return true;
  return dropChatsOnTask(v.plan, target);
}

/**
 * プロジェクトのボードのレーン: タスクで、カードをタスクのレーンへドラッグして落とすと、そのタスクにつなぐ（ほかのタスクのものは確かめてつなぎ替える）。
 * 「タスクなし」のレーンへ落とすと外す（確かめない）。扱いはサイドバーのタスク別の見出しと同じ planTaskDrop と dropChatsOnTask。
 * lanes は描いているレーン（落とし先のキーからタスクを引く）。enabled でなければ何も付けない。laneProps は BoardLanes のレーンの要素に付ける
 * （重ねている間は .drop-target、落とせなければ .drop-blocked）
 */
export function useTaskLaneDrop(projectId: number | undefined, lanes: readonly Lane[], enabled: boolean): { laneProps?: (lane: Lane) => Record<string, unknown> } {
  /** レーンのキー → つなぐ先 */
  const targetOf = (key: string): TaskDropTarget | undefined => {
    const lane = lanes.find((l) => l.key === key);
    return lane && projectId !== undefined ? laneTaskTarget(projectId, lane) : undefined;
  };
  const drop = useChatDropTargets<string, TaskDropPlan<Chat>>(
    (chats, key) => {
      const target = targetOf(key);
      return target ? planTaskDrop(chats, target, chatDropLookup) : { kind: "pass" };
    },
    (plan, key) => {
      const target = targetOf(key);
      if (target) void dropChatsOnTask(plan, target);
    },
  );
  if (!enabled || projectId === undefined) return {};
  return {
    laneProps: (lane) => {
      if (!targetOf(lane.key)) return {};
      const className = drop.over === lane.key ? (drop.blockedAt(lane.key) ? "drop-blocked" : "drop-target") : undefined;
      return { ...drop.propsFor(lane.key), className };
    },
  };
}
