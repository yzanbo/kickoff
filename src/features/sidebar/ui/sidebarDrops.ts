import type { Chat } from "@shared/chat/types";
import {
  archiveRule,
  groupRule,
  projectMoveRule,
  restoreRule,
  taskRule,
  type ArchivePlan,
  type ArchiveTargetContext,
  type GroupTargetContext,
  type GroupTargetPlan,
  type ProjectTargetContext,
  type TargetRules,
  type TaskDropPlan,
  type TaskDropTarget,
} from "@/features/chatList/ui";
import { childRowRule, rowRule, type RowDropPlan, type RowTargetContext } from "./rowDropModel";

// サイドバーの落とし先の種類と判断の表（純粋）。チャット・下書きを運ぶ落とし先で、プロジェクトとグループの並べ替えは useReorder のまま

/** サイドバーの落とし先の種類（種類 → 判断に要る値と、落としたときの動きが受ける計画） */
export interface SidebarDropTypes {
  /** プロジェクトのページ（縦並びのまとまり・スライドの 1 ページ。ほかのプロジェクトのチャットを移す） */
  projectPage: { context: ProjectTargetContext; plan: Chat[] };
  /** スライドの丸（ほかのプロジェクトのチャットを移す） */
  projectDot: { context: ProjectTargetContext; plan: Chat[] };
  /** いちばん下の「アーカイブ済み」 */
  archiveFoot: { context: ArchiveTargetContext; plan: ArchivePlan<Chat> };
  /** アーカイブ済みのまとまりがないときの「アーカイブ済みへ」の行 */
  archiveRow: { context: ArchiveTargetContext; plan: ArchivePlan<Chat> };
  /** まとまり（グループ・No Chat Group・作業場所）の中の「アーカイブ済み」 */
  bucketArchive: { context: ArchiveTargetContext; plan: ArchivePlan<Chat> };
  /** 見出しの下の一覧（グループの見出しを出していないとき。アーカイブ済みを戻す） */
  restoreList: { context: ProjectTargetContext; plan: Chat[] };
  /** グループ（下書きも） */
  group: { context: GroupTargetContext; plan: GroupTargetPlan };
  /** No Chat Group（下書きも） */
  ungrouped: { context: GroupTargetContext; plan: GroupTargetPlan };
  /** タスクのまとまり（タスク・タスクなし） */
  taskBucket: { context: TaskDropTarget; plan: TaskDropPlan<Chat> };
  /** 行（並べ替えと子の行） */
  row: { context: RowTargetContext; plan: RowDropPlan };
  /** 子の行だけの行 */
  childRow: { context: RowTargetContext; plan: RowDropPlan };
}

export const SIDEBAR_DROP_RULES = {
  projectPage: projectMoveRule,
  projectDot: projectMoveRule,
  archiveFoot: archiveRule,
  archiveRow: archiveRule,
  bucketArchive: archiveRule,
  restoreList: restoreRule,
  group: groupRule,
  ungrouped: groupRule,
  taskBucket: taskRule,
  row: rowRule,
  childRow: childRowRule,
} satisfies TargetRules<SidebarDropTypes>;
