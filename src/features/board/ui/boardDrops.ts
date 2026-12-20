import type { Chat } from "@shared/chat/types";
import { groupRule, taskRule, type GroupTargetContext, type GroupTargetPlan, type TargetRules, type TaskDropPlan, type TaskDropTarget } from "@/features/chatList/ui";

// ボードの落とし先の種類と判断の表（純粋）。グループの列・レーンの並べ替えは useReorder のまま

/** ボードの落とし先の種類（種類 → 判断に要る値と、落としたときの動きが受ける計画） */
export interface BoardDropTypes {
  /** プロジェクトのボードのタスクのレーン（タスク・タスクなし） */
  taskLane: { context: TaskDropTarget; plan: TaskDropPlan<Chat> };
  /** グループの列（全プロジェクトのボード・プロジェクトのボードのグループの列）と、グループのレーン */
  group: { context: GroupTargetContext; plan: GroupTargetPlan };
}

export const BOARD_DROP_RULES = { taskLane: taskRule, group: groupRule } satisfies TargetRules<BoardDropTypes>;
