import type { Chat } from "@shared/chat/types";
import type { BeforeChange } from "@/features/chat/ui";
import { chatDropLookup, dropChatsOnTask, planTaskDrop, taskDropTargetOf, useTaskTargets, type ChatBucket, type TaskDropTarget } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardDropTypes } from "./boardDrops";

type Lane = ChatBucket<PlacedDraft>;

/**
 * タスクのレーンの中のグループの列へ落としたチャットを、レーンのタスクにつなぐ・外すもの（グループの列の beforeMove。グループを移す確かめのあと・移す前に呼ばれる）。
 * 答えは断られたチャットで、グループも移さない（つなぎ替えをやめた・1 件もつなげなかった（外せなかった）ら null で、何も移さない）。
 * レーンに落とせないものなら、これを作らずに null（何も聞かずにやめる。理由は、レーンの判断から運んでいる間に出る。ほかのウィンドウから運んだときは落としたあと）。ほかのプロジェクトのチャットは、
 * 移すまではつなげないので何もせず、移したあとに、移したチャットでもう一度作って呼ばれる（移すと元のタスクから外れ、レーンのタスクにつなげる）。
 * 見るのは親のないチャットだけ（グループの列は子チャットを移さず、子チャットは親と同じタスクになる。混ざった子チャットでドロップ全体を止めない）
 */
export function linkBeforeGroupMove(chats: readonly Chat[], target: TaskDropTarget): BeforeChange | null {
  const v = planTaskDrop(chats.filter((c) => c.parent_chat_id === null), target, chatDropLookup);
  if (v.kind === "blocked") return null;
  const asked = v.kind === "ok" ? [...v.plan.link, ...v.plan.unlink] : [];
  if (v.kind !== "ok" || asked.length === 0) return () => Promise.resolve(new Set());
  return async () => {
    const done = await dropChatsOnTask(v.plan, target);
    return done.length === 0 ? null : new Set(asked.filter((c) => !done.includes(c)).map((c) => c.id));
  };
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
