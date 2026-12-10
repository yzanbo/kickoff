import type { Chat } from "@shared/chat/types";
import { dropChatsOnTask, type TaskDropTarget } from "./chatTasks";
import { chatDropLookup } from "./dropActions";
import { planTaskDrop, type TaskDropPlan } from "./dropPlan";
import { useChatDropTargets } from "./drag";

/**
 * タスクのまとまりへのチャットの落とし先（サイドバーのタスク別の見出し・ボードのタスクのレーンで同じ。key で見分け、targetOf が undefined の key は落とし先にしない）。
 * 落とせるかは planTaskDrop（先祖は読み込んだ一覧から引く）、落としたら dropChatsOnTask でつなぐ・外す（つなぎ替えは確かめてから）。
 * propsFor(key) を落とし先の要素に、classFor(key) をそのクラスに渡す（重ねている間は drop-target、落とせなければ drop-blocked）
 */
export function useTaskDropTargets<K>(targetOf: (key: K) => TaskDropTarget | undefined) {
  const drop = useChatDropTargets<K, TaskDropPlan<Chat>>(
    (chats, key) => {
      const target = targetOf(key);
      return target ? planTaskDrop(chats, target, chatDropLookup) : { kind: "pass" };
    },
    (plan, key) => {
      const target = targetOf(key);
      if (target) void dropChatsOnTask(plan, target);
    },
  );
  return {
    propsFor: drop.propsFor,
    classFor: (key: K) => (drop.over === key ? (drop.blockedAt(key) ? "drop-blocked" : "drop-target") : undefined),
  };
}
