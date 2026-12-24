import type { Chat } from "@shared/chat/types";
import type { PanelTab } from "@/features/panel/ui";
import type { NewChatDraft } from "@/features/composer/ui";
import { runWithAlert } from "@/features/groups/ui";
import {
  dropChatsOnTask,
  dropChatsToGroup,
  groupPlanSize,
  planGroupDrop,
  planTaskDrop,
  taskDropTargetOf,
  type BucketHead,
  type DropLookup,
  type GroupDropHandles,
  type GroupDropPlan,
  type GroupDropTarget,
  type TaskDropPlan,
  type TaskDropTarget,
} from "@/features/chatList/ui";
import { setDraftGroup } from "@/features/chatPanel/ui/drafts/panelDrafts";

/**
 * タブをまとまりに落としたときに変えるもの: チャットのグループ（アーカイブ済みは戻し、子チャットは親から外す。plan は chatList の planGroupDrop の結果）/
 * 送る前の新しいチャット（下書き）の作成先のグループ（groupId が null ならグループなし）/ チャットのタスク（target.task が null ならタスクから外す。plan は planTaskDrop の結果）
 */
export type ClusterTabDrop =
  | { kind: "group"; target: GroupDropTarget; plan: GroupDropPlan<Chat> }
  | { kind: "draft"; tabKey: string; groupId: number | null; groupName: string | undefined }
  | { kind: "task"; target: TaskDropTarget; plan: TaskDropPlan<Chat> };

/** 運んでいるタブ: own = いま入っているまとまり / chat = チャットのタブのチャット / draft = 新しいチャットのタブの下書き（どちらも、なければ undefined） */
export interface DraggedTab {
  tab: PanelTab;
  own: BucketHead;
  chat?: Chat;
  draft?: Pick<NewChatDraft, "projectId" | "group">;
}

/** チャットを入れられるまとまりのグループ（自分で作ったグループ = その ID / グループなし = null）。ほかのまとまり（アーカイブ済み・作業場所・その他）は undefined */
export function clusterGroupOf(cluster: BucketHead): number | null | undefined {
  if (cluster.projectId === undefined) return undefined;
  if (cluster.kind === "group" && cluster.group) return cluster.group.id;
  if (cluster.kind === "ungrouped") return null;
  return undefined;
}

/** グループのまとまりが受けるもの（サイドバーのグループと同じ。ほかのプロジェクトのチャットだけは、タブの列の中では移さない） */
const GROUP_HANDLES: GroupDropHandles = { archived: true, foreign: false, child: true };

/**
 * タブをまとまりに落としたら、どのグループへ移すか・どのタスクにつなぐか（落とせない・落としても何も変わらないなら null）。
 * チャットは、サイドバーの見出しへ落としたときと同じ planGroupDrop・planTaskDrop で決める。自分のまとまりへ落とすのは、その中の並べ替えなので null。
 * 下書きは同じプロジェクトのグループ・グループなしだけで、タスクにはつながない。チャットの分からないタブ・ほかの種類のタブは移さない
 */
export function clusterTabDrop(cluster: BucketHead, { tab, own, chat, draft }: DraggedTab, lookup: DropLookup<Chat>): ClusterTabDrop | null {
  if (cluster.key === own.key) return null;
  const task = taskDropTargetOf(cluster);
  if (task) {
    if (tab.kind !== "chat" || !chat) return null;
    const v = planTaskDrop([chat], task, lookup);
    return v.kind === "ok" && v.plan.link.length + v.plan.unlink.length > 0 ? { kind: "task", target: task, plan: v.plan } : null;
  }
  const { projectId, group } = cluster;
  const groupId = clusterGroupOf(cluster);
  if (projectId === undefined || groupId === undefined) return null;
  if (tab.kind === "new") {
    if (!draft || draft.projectId !== projectId || (draft.group ?? null) === groupId) return null;
    return { kind: "draft", tabKey: tab.key, groupId, groupName: group?.name };
  }
  if (tab.kind !== "chat" || !chat) return null;
  const v = planGroupDrop([chat], { projectId, groupId, handles: GROUP_HANDLES }, lookup);
  return v.kind === "ok" && groupPlanSize(v.plan) > 0 ? { kind: "group", target: { projectId, groupId, groups: group ? [group] : [] }, plan: v.plan } : null;
}

/** 決めたものを変える（panel は落としたタブの列のパネル。戻す・親から外す・つなぎ替えるのは確かめてから、失敗は知らせる） */
export function runClusterTabDrop(drop: ClusterTabDrop, panel: string): void {
  if (drop.kind === "group") runWithAlert(() => dropChatsToGroup(drop.plan, drop.target), "グループを移せませんでした");
  else if (drop.kind === "task") void dropChatsOnTask(drop.plan, drop.target);
  else setDraftGroup({ panel, key: drop.tabKey }, drop.groupId ?? undefined, drop.groupName);
}
