import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { busyBlockReason, chatsApi, confirmArchiveChats, confirmChatsToGroup, eachChat, knownChat, moveDroppedChatToProject, type BeforeChange } from "@/features/chat/ui";
import { detachBlockReason, detachChild, detachChildNow } from "@/features/childChats/ui";
import { groupNameIn } from "@/features/groups/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import { groupPlanSize, planGroupDrop, type ArchivePlan, type DropLookup, type GroupDropPlan } from "./dropPlan";

// 落とした・まとめて選んだチャットを扱う（dropPlan.ts の判断のあと。1 件なら名前を出す 1 件の確かめ、2 件以上なら確かめを 1 回にまとめる）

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

/** ドラッグで落としたアーカイブ済みのチャットを戻す（確かめてから。confirmArchiveChats）。groupId を渡すと、そのグループへも移す。やめた・戻せなかったら false */
export async function restoreDroppedChats(chats: readonly Chat[], groupId?: number | null, before?: BeforeChange): Promise<boolean> {
  try {
    if (chats.length === 0 || !chats.every((c) => c.archived_at) || !(await confirmArchiveChats(oneOrAll(chats), before))) return false;
  } catch (e) {
    void reportFailure("アーカイブから戻せませんでした")(e);
    return false;
  }
  await regroupChats(chats, groupId);
  return true;
}

/**
 * ドラッグで落としたチャットをアーカイブする（planArchiveDrop の結果。確かめてから）。
 * groupId を渡すと、regroup のものをそのグループへも移す（グループの中の「アーカイブ済み」へ、ほかのグループのチャットを落としたとき。null = グループから外す）。
 * アーカイブするものがなければ（もうアーカイブ済み）、移すだけ
 */
export async function archiveDroppedChats({ archive, regroup }: ArchivePlan<Chat>, groupId?: number | null): Promise<void> {
  try {
    if (archive.length > 0 && !(await confirmArchiveChats(oneOrAll(archive)))) return;
  } catch (e) {
    return void reportFailure("アーカイブできませんでした")(e);
  }
  await regroupChats(regroup, groupId);
}

/** 戻した・アーカイブしたあとに、グループも移す（もうそのグループのもの・undefined ならそのまま）。先の操作は済んでいるので、断られたらグループのことだけを知らせる */
async function regroupChats(chats: readonly Chat[], groupId: number | null | undefined): Promise<void> {
  if (groupId === undefined) return;
  const moving = chats.filter((c) => c.group_id !== groupId);
  await eachChat(moving, "グループを移せませんでした", (c) => chatsApi.setChatGroup(c.id, groupId));
}

/**
 * 落とした先（ほかのプロジェクトのチャットは projectId のプロジェクトへ移す。名前と種類の写しは渡さず、使うときにいまの一覧から引く）。
 * groupId は null = グループなし・groups は確かめの文に出す名前を引くそのプロジェクトのグループ。note は除いたものの知らせ。before は外側の落とし先の変更
 */
export interface GroupDropTarget {
  projectId: number;
  groupId: number | null;
  groups: readonly ChatGroup[];
  note?: string | null;
  before?: BeforeChange;
}

/**
 * グループ（とグループなし）へ落としたチャットを扱う（planGroupDrop の結果）。ほかのプロジェクトのものは確かめてからそのプロジェクトへ移して入れ、
 * 同じプロジェクトのものは、1 件ならそれぞれの扱い（グループを移す・確かめて戻す・確かめて親から外す）、2 件以上なら確かめを 1 回にまとめる（confirmChatsToGroup）。
 * 順番は、確かめる → before（false ならやめる）→ 変える: 先に外側を変えると、確かめでやめたときに外側だけが変わる。もう全部がそのグループにあっても before は呼ぶ。
 * 移したら true（まとめて移したうちの一部を断られ、知らせたときも）。確かめでやめた・1 件も移せずに知らせたら false。
 * 1 件のグループの移動の失敗と、移す先のプロジェクトがないときは投げる（呼ぶ側が知らせる）
 */
export async function dropChatsToGroup(plan: GroupDropPlan<Chat>, { projectId, groupId, groups, note, before }: GroupDropTarget): Promise<boolean> {
  const groupName = groupNameIn(groups, groupId) ?? NO_GROUP_LABEL;
  if (plan.foreign.length > 0) {
    const project = currentProjectsIndex().projectsById.get(projectId);
    if (!project) throw new Error("プロジェクトが見つかりません");
    return moveDroppedChatToProject(plan.foreign, project, { group: groupId === null ? undefined : { id: groupId, name: groupName }, before });
  }
  const total = groupPlanSize(plan);
  if (total === 1 && plan.restore.length === 1) return restoreDroppedChats(plan.restore, groupId, before);
  if (total === 1 && plan.detach.length === 1) return detachDroppedChat(plan.detach[0], { parentId: null, groupId, groupName }, before);
  if (!(await confirmChatsToGroup({ count: total, restore: plan.restore.length, detach: plan.detach.length, groupName, skipped: note }))) return false;
  if (before && !(await before())) return false;
  const restoring = new Set(plan.restore);
  const detaching = new Set(plan.detach);
  const sent = await eachChat(oneOrAll([...plan.restore, ...plan.detach, ...plan.move]), "移動できませんでした", async (chat) => {
    if (detaching.has(chat)) return detachChildNow(chat, { parentId: null, groupId });
    if (restoring.has(chat)) await chatsApi.archiveChat(chat.id, false);
    if (chat.group_id !== groupId) await chatsApi.setChatGroup(chat.id, groupId);
  });
  return total === 0 || sent.length > 0;
}

/**
 * 選んだチャット（どれも同じプロジェクト）を、まとめてグループ（null = グループから外す）へ移す（下の欄の「移動」と、選んだ行の右クリック）。
 * 扱いは、ドラッグで落としたときと同じ（planGroupDrop → dropChatsToGroup。アーカイブ済みは戻さず、グループだけ移す）。除いたもの（作業中で親から外せない子チャット）は、
 * 運んでいる間のカーソルの横の知らせがないので、移したあとに知らせる。やめた・1 件も移せなかったら false（失敗は知らせる）
 */
export async function moveChatsToGroup(chats: readonly Chat[], groupId: number | null, groups: readonly ChatGroup[]): Promise<boolean> {
  const projectId = chats[0].project_id;
  const v = planGroupDrop(chats, { projectId, groupId, handles: { archived: false, foreign: false, child: true } }, chatDropLookup);
  if (v.kind === "blocked") void alert("グループへ移せません", v.reason);
  if (v.kind !== "ok") return false;
  try {
    const moved = await dropChatsToGroup(v.plan, { projectId, groupId, groups, note: v.note });
    if (moved && v.note) showToast(`${v.note}でした`);
    return moved;
  } catch (e) {
    void reportFailure("グループを移せませんでした")(e);
    return false;
  }
}

/** ドラッグで落とした子チャット 1 件を、確かめてから親から外す（detachChild）。やめた・外せなかったら false */
async function detachDroppedChat(...args: Parameters<typeof detachChild>): Promise<boolean> {
  try {
    return (await detachChild(...args)) !== null;
  } catch (e) {
    void reportFailure("親から外せませんでした")(e);
    return false;
  }
}
