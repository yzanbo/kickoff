import type { Chat } from "@shared/chat/types";
import { dropChatsOnTask, type TaskDropTarget } from "./chatTasks";
import type { TaskDropPlan } from "./dropPlan";
import type { DropTypes, KindsOf } from "./dropTargetModel";
import { targetMarkClass, useTargetMarks, useTargetProps } from "./useDropReceiver";

/** タスクの落とし先の判断に要る値と計画（画面の種類の表で、タスクのまとまりの種類がこの形） */
interface TaskTarget {
  context: TaskDropTarget;
  plan: TaskDropPlan<Chat>;
}

/**
 * タスクのまとまりを、受け手（useDropReceiver）の落とし先にする（サイドバーのタスク別の見出し・ボードのタスクのレーンで同じ。T は画面の種類の表、kind はその表のタスクの形の種類）。
 * 落とせるかは判断の表の taskRule（planTaskDrop）、落としたら dropChatsOnTask でつなぐ・外す（つなぎ替えは確かめてから）。
 * propsFor(key, target) を落とし先の要素に、classFor(key) をそのクラスに渡す（重ねている間は drop-target、落とせなければ drop-blocked）
 */
export function useTaskTargets<T extends DropTypes<T>>(kind: KindsOf<T, TaskTarget>) {
  const targets = useTargetProps<Record<KindsOf<T, TaskTarget>, TaskTarget>>();
  const markOf = useTargetMarks(targets.uid);
  return {
    propsFor: (key: string, target: TaskDropTarget) => targets.propsFor(kind, key, target, (plan) => void dropChatsOnTask(plan, target)),
    classFor: (key: string) => targetMarkClass(markOf(key)),
  };
}
