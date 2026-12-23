import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { errorMessage } from "@shared/foundation/errors";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { busyBlockReason, chatsApi, confirmArchiveChats, confirmChatsToGroup, eachChat, knownChat, moveDroppedChatToProject } from "@/features/chat/ui";
import { detachBlockReason, detachChild, detachChildNow } from "@/features/childChats/ui";
import { groupNameIn } from "@/features/groups/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import { groupPlanSize, type ArchivePlan, type DropLookup, type GroupDropPlan } from "./dropPlan";

// 落としたチャットを扱う（dropPlan.ts の判断のあと。1 件なら名前を出す 1 件の確かめ、2 件以上なら確かめを 1 回にまとめる）

/** 判断に要る外の値（読み込んだ一覧・作業中かと移せる先の決まりはコアと同じ busyBlockReason・detachBlockReason・moveTargetRefusal） */
export const chatDropLookup: DropLookup<Chat> = {
  parentOf: (id) => knownChat(id)?.parent_chat_id ?? null,
  busyReason: (chat, action) => busyBlockReason(chat.id, action),
  detachReason: (chat) => detachBlockReason(knownChat(chat.id) ?? chat),
  projectRefusal: (projectId) => {
    const project = currentProjectsIndex().projectsById.get(projectId);
    return project ? moveTargetRefusal(project) : null;
  },
};

/** 1 つだけなら直に、2 つ以上なら配列で渡す（confirmArchiveChats・eachChat は、1 件を直に渡すと失敗を投げ、配列なら最後にまとめて知らせる） */
const oneOrAll = <T>(list: readonly T[]): T | readonly T[] => (list.length === 1 ? list[0] : list);

/** ドラッグで落としたアーカイブ済みのチャットを戻す（確かめてから。confirmArchiveChats）。groupId を渡すと、そのグループへも移す */
export async function restoreDroppedChats(chats: readonly Chat[], groupId?: number | null) {
  try {
    if (chats.length === 0 || !chats.every((c) => c.archived_at) || !(await confirmArchiveChats(oneOrAll(chats)))) return;
    const moving = groupId === undefined ? [] : chats.filter((c) => c.group_id !== groupId);
    if (moving.length > 0) await eachChat(oneOrAll(moving), "移動", (c) => chatsApi.setChatGroup(c.id, groupId ?? null));
  } catch (e) {
    reportFailure("アーカイブから戻せませんでした")(e);
  }
}

/**
 * ドラッグで落としたチャットをアーカイブする（planArchiveDrop の結果。確かめてから）。
 * groupId を渡すと、regroup のものをそのグループへも移す（グループの中の「アーカイブ済み」へ、ほかのグループのチャットを落としたとき。null = グループから外す）。
 * アーカイブするものがなければ（もうアーカイブ済み）、移すだけ
 */
export async function archiveDroppedChats({ archive, regroup }: ArchivePlan<Chat>, groupId?: number | null) {
  try {
    if (archive.length > 0 && !(await confirmArchiveChats(oneOrAll(archive)))) return;
    if (groupId !== undefined && regroup.length > 0) await eachChat(oneOrAll(regroup), "移動", (c) => chatsApi.setChatGroup(c.id, groupId));
  } catch (e) {
    reportFailure("アーカイブできませんでした")(e);
  }
}

/**
 * 落とした先（ほかのプロジェクトのチャットは projectId のプロジェクトへ移す。名前と種類の写しは渡さず、使うときにいまの一覧から引く）。
 * groupId は null = グループなし・groups は確かめの文に出す名前を引くそのプロジェクトのグループ。note は除いたものの知らせ
 */
export interface GroupDropTarget {
  projectId: number;
  groupId: number | null;
  groups: readonly ChatGroup[];
  note?: string | null;
}

/**
 * グループ（とグループなし）へ落としたチャットを扱う（planGroupDrop の結果）。ほかのプロジェクトのものは確かめてからそのプロジェクトへ移して入れ、
 * 同じプロジェクトのものは、1 件ならそれぞれの扱い（グループを移す・確かめて戻す・確かめて親から外す）、2 件以上なら確かめを 1 回にまとめる
 * （confirmChatsToGroup）。1 件のグループの移動の失敗と、移す先のプロジェクトがないときは投げる（呼ぶ側が知らせる）
 */
export async function dropChatsToGroup(plan: GroupDropPlan<Chat>, { projectId, groupId, groups, note }: GroupDropTarget): Promise<void> {
  const groupName = groupNameIn(groups, groupId) ?? NO_GROUP_LABEL;
  if (plan.foreign.length > 0) {
    const project = currentProjectsIndex().projectsById.get(projectId);
    if (!project) throw new Error("プロジェクトが見つかりません");
    return moveDroppedChatToProject(plan.foreign, project, groupId === null ? undefined : { id: groupId, name: groupName });
  }
  const total = groupPlanSize(plan);
  if (total === 0) return;
  if (total === 1) {
    const [restore] = plan.restore;
    if (restore) return restoreDroppedChats([restore], groupId);
    const [detach] = plan.detach;
    if (detach) return void detachChild(detach, { parentId: null, groupId, groupName }).catch((e: unknown) => alert("親から外せませんでした", errorMessage(e)));
    await chatsApi.setChatGroup(plan.move[0].id, groupId);
    return;
  }
  if (!(await confirmChatsToGroup({ count: total, restore: plan.restore.length, detach: plan.detach.length, groupName, skipped: note }))) return;
  const restoring = new Set(plan.restore);
  const detaching = new Set(plan.detach);
  await eachChat([...plan.restore, ...plan.detach, ...plan.move], "移動", async (chat) => {
    if (detaching.has(chat)) return detachChildNow(chat, { parentId: null, groupId });
    if (restoring.has(chat)) await chatsApi.archiveChat(chat.id, false);
    if (chat.group_id !== groupId) await chatsApi.setChatGroup(chat.id, groupId);
  });
}
