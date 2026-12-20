import type { Chat } from "@shared/chat/types";
import { dropChatsOnTask, type TaskDropTarget } from "./chatTasks";
import { chatDropLookup } from "./dropActions";
import { planTaskDrop, type TaskDropPlan } from "./dropPlan";
import { useChatDropTargets } from "./drag";
import { targetMarkClass, useTargetMarks, useTargetProps } from "./useDropReceiver";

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

/**
 * タスクのまとまりを、受け手（useDropReceiver）の落とし先にする（サイドバーのタスク別の見出し・ボードのタスクのレーンで同じ。kind は画面の種類の表の名前）。
 * 落とせるかは判断の表の taskRule（planTaskDrop）、落としたら dropChatsOnTask でつなぐ・外す（つなぎ替えは確かめてから）。
 * propsFor(key, target) を落とし先の要素に、classFor(key) をそのクラスに渡す（重ねている間は drop-target、落とせなければ drop-blocked）
 */
export function useTaskTargets<K extends string>(kind: K) {
  const targets = useTargetProps<Record<K, { context: TaskDropTarget; plan: TaskDropPlan<Chat> }>>();
  const markOf = useTargetMarks(targets.uid);
  return {
    propsFor: (key: string, target: TaskDropTarget) => targets.propsFor(kind, key, target, (plan) => void dropChatsOnTask(plan, target)),
    classFor: (key: string) => targetMarkClass(markOf(key)),
  };
}
