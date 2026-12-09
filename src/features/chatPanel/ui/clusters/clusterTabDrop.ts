import type { Chat } from "@shared/chat/types";
import type { PanelTab } from "@/features/panel/ui";
import type { NewChatDraft } from "@/features/composer/ui";
import { planTaskDrop, type BucketHead, type BucketTask, type TaskDropPlan, type TaskDropTarget } from "@/features/chatList/ui";

/**
 * タブをまとまりに落としたときに変えるもの: チャットのグループ / 送る前の新しいチャット（下書き）の作成先のグループ（groupId が null ならグループなし）/
 * チャットのタスク（target.task が null ならタスクから外す。plan は chatList の planTaskDrop の結果）
 */
export type ClusterTabDrop =
  | { kind: "chat"; chatId: number; groupId: number | null }
  | { kind: "draft"; tabKey: string; groupId: number | null; groupName: string | undefined }
  | { kind: "task"; target: TaskDropTarget; plan: TaskDropPlan<Chat> };

/** チャットを入れられるまとまりのグループ（自分で作ったグループ = その ID / グループなし = null）。ほかのまとまり（固定・アーカイブ済み・作業場所・その他）は undefined */
export function clusterGroupOf(cluster: BucketHead): number | null | undefined {
  if (cluster.projectId === undefined) return undefined;
  if (cluster.kind === "group" && cluster.group) return cluster.group.id;
  if (cluster.kind === "ungrouped") return null;
  return undefined;
}

/** チャットをつなぐまとまりのタスク（タスク = そのタスク / タスクなし = null。外す）。ほかのまとまりは undefined */
export function clusterTaskOf(cluster: BucketHead): BucketTask | null | undefined {
  if (cluster.projectId === undefined) return undefined;
  if (cluster.kind === "task" && cluster.task) return cluster.task;
  if (cluster.kind === "untasked") return null;
  return undefined;
}

/** 1 つのタブのチャットだけを運ぶので、先祖の並びは要らない */
const NO_PARENTS = { parentOf: () => null };

/**
 * タブ（chat はそのチャット）をまとまりに落としたら、どのグループへ移すか・どのタスクにつなぐか（変えないなら null）。
 * draft は新しいチャットのタブの下書き。同じプロジェクトのグループ・グループなしだけで、いまと同じグループ・子チャット（グループに入らない）・チャットの分からないタブ・チャット以外のタブは移さない。
 * タスク・タスクなしのまとまりはサイドバーの見出しへ落としたときと同じ planTaskDrop で決め、変えるものがなければ null（下書きはつながない）
 */
export function clusterTabDrop(cluster: BucketHead, tab: PanelTab, chat: Chat | undefined, draft?: Pick<NewChatDraft, "projectId" | "group">): ClusterTabDrop | null {
  const task = clusterTaskOf(cluster);
  if (task !== undefined) {
    if (tab.kind !== "chat" || !chat || cluster.projectId === undefined) return null;
    const target = { projectId: cluster.projectId, task };
    const v = planTaskDrop([chat], target, NO_PARENTS);
    return v.kind === "ok" && v.plan.link.length + v.plan.unlink.length > 0 ? { kind: "task", target, plan: v.plan } : null;
  }
  const groupId = clusterGroupOf(cluster);
  if (groupId === undefined) return null;
  if (tab.kind === "new") {
    if (!draft || draft.projectId !== cluster.projectId || (draft.group ?? null) === groupId) return null;
    return { kind: "draft", tabKey: tab.key, groupId, groupName: cluster.group?.name };
  }
  if (tab.kind !== "chat" || !chat || chat.parent_chat_id !== null || chat.project_id !== cluster.projectId || chat.group_id === groupId) return null;
  return { kind: "chat", chatId: chat.id, groupId };
}
