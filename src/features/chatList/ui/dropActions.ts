import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { alert, okOrReport } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import {
  busyBlockReason,
  chatsApi,
  confirmArchiveChats,
  confirmChatsToGroup,
  eachChat,
  knownChat,
  knownParentOf,
  moveDroppedChatToProject,
  settledOf,
  topmostChats,
  type BeforeChange,
} from "@/features/chat/ui";
import { detachBlockReason, detachChild, detachChildNow } from "@/features/childChats/ui";
import { groupNameIn } from "@/features/groups/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import { groupPlanSize, leaveOut, planGroupDrop, type ArchivePlan, type DropLookup, type GroupDropPlan } from "./dropPlan";
import { GROUP_REFUSED } from "./dropRuleModel";

// 落とした・まとめて選んだチャットを扱う（dropPlan.ts の判断のあと。1 件なら名前を出す 1 件の確かめ、2 件以上なら確かめを 1 回にまとめる）

/** 判断に要る外の値（読み込んだ一覧・作業中かと移せる先の決まりはコアと同じ busyBlockReason・detachBlockReason・moveTargetRefusal） */
export const chatDropLookup: DropLookup<Chat> = {
  parentOf: knownParentOf,
  busyReason: (chat, action) => busyBlockReason(chat.id, action),
  detachReason: (chat) => detachBlockReason(knownChat(chat.id) ?? chat),
  projectRefusal: (projectId) => {
    const project = currentProjectsIndex().projectsById.get(projectId);
    return project ? moveTargetRefusal(project) : null;
  },
};

/** アーカイブする・戻すのと一緒に移すグループ（null = グループから外す・undefined = 変えない。子チャットは親の所に出るので変えない） */
const groupWith = (chat: Chat, groupId: number | null | undefined) => (chat.parent_chat_id === null ? groupId : undefined);

/** 断られたものはない（BeforeChange の答え） */
const NONE: ReadonlySet<number> = new Set();

/** ドラッグで落としたアーカイブ済みのチャットを戻す（確かめてから。confirmArchiveChats）。groupId を渡すと、一緒にそのグループへ移す。やめた・戻せなかったら false */
export const restoreDroppedChats = async (chats: readonly Chat[], groupId?: number | null, before?: BeforeChange): Promise<boolean> =>
  chats.length > 0 && chats.every((c) => c.archived_at) && confirmArchiveChats(chats, { before, groupOf: (c) => groupWith(c, groupId) });

/**
 * ドラッグで落としたチャットをアーカイブする（planArchiveDrop の結果。確かめてから）。groupId を渡すと、一緒にそのグループへも移す
 * （グループの中の「アーカイブ済み」へ、ほかのグループのチャットを落としたとき）。
 * もうアーカイブ済みのもの（regroup）は、確かめの答えのあとにグループだけを移す（アーカイブするものがなければ、聞かずに移す）
 */
export async function archiveDroppedChats({ archive, regroup }: ArchivePlan<Chat>, groupId?: number | null): Promise<void> {
  const moveArchived = async () => {
    await eachChat(regroup, "グループを移せませんでした", (c) => chatsApi.setChatGroup(c.id, groupId ?? null));
    return NONE;
  };
  if (archive.length === 0) await moveArchived();
  else await confirmArchiveChats(archive, { before: moveArchived, groupOf: (c) => groupWith(c, groupId) });
}

/**
 * 落とした先（ほかのプロジェクトのチャットは projectId のプロジェクトへ移す。名前と種類の写しは渡さず、使うときにいまの一覧から引く）。
 * groupId は null = グループなし・groups は確かめの文に出す名前を引くそのプロジェクトのグループ。note は除いたものの知らせで、運んでいる間に
 * 出ていなければ（noteUnseen。ほかのウィンドウから運んだとき）、移したあとにも知らせる（確かめの文に出したら、2 回は出さない）。
 * before と after は、外側の落とし先の変更（ボードのタスクのレーンのタスクにつなぐ・外す）: 同じプロジェクトのものは before をグループを移す前に、
 * ほかのプロジェクトのものは after を移したあとに（移すと元のタスクから外れるため。moved は移したあとの形）。
 * onSent は、終わったときに移せたものを受ける（断られたものを選んだまま残すため。もう全部がそのグループにあれば空。やめた・1 件も移せなかったら呼ばない）
 */
export interface GroupDropTarget {
  projectId: number;
  groupId: number | null;
  groups: readonly ChatGroup[];
  note?: string | null;
  noteUnseen?: boolean;
  before?: BeforeChange;
  after?: (moved: readonly Chat[]) => Promise<unknown>;
  onSent?: (sent: readonly Chat[]) => void;
}

/**
 * グループ（とグループなし）へ落としたチャットを扱う（planGroupDrop の結果）。ほかのプロジェクトのものは確かめてからそのプロジェクトへ移して入れ（アーカイブ済みなら戻すのも）、
 * 同じプロジェクトのものは、1 件ならそれぞれの扱い（グループを移す・確かめて戻す・確かめて親から外す（アーカイブ済みなら戻すのも））、2 件以上なら確かめを 1 回にまとめる（confirmChatsToGroup）。
 * 順番は、確かめる → before（null ならやめる。断られたものと、それについていくものは移さない）→ 変える: 先に外側を変えると、確かめでやめたときに外側だけが変わる。
 * もう全部がそのグループにあっても before は呼ぶ。
 * 移したら true（まとめて移したうちの一部を断られ、知らせたときも）。確かめでやめた・1 件も移せずに知らせたら false。
 * 1 件のグループの移動の失敗と、移す先のプロジェクトがないときは投げる（呼ぶ側が知らせる）
 */
export async function dropChatsToGroup(plan: GroupDropPlan<Chat>, { projectId, groupId, groups, note, noteUnseen, before, after, onSent }: GroupDropTarget): Promise<boolean> {
  const groupName = groupNameIn(groups, groupId) ?? NO_GROUP_LABEL;
  /** 終わり（moved は移したか、sent は移せたもの、noted は note を確かめの文に出したか） */
  const finish = (moved: boolean, sent: readonly Chat[], noted = false): boolean => {
    if (!moved) return false;
    if (note && noteUnseen && !noted) tellSkipped(note);
    onSent?.(sent);
    return true;
  };
  if (plan.foreign.length > 0) {
    const project = currentProjectsIndex().projectsById.get(projectId);
    if (!project) throw new Error("プロジェクトが見つかりません");
    const moved = await moveDroppedChatToProject(plan.foreign, project, { group: groupId === null ? undefined : { id: groupId, name: groupName }, restore: plan.restore });
    if (moved.length > 0) await after?.(moved);
    return finish(moved.length > 0, moved);
  }
  const total = groupPlanSize(plan);
  if (total === 1 && plan.detach.length === 1) return finish(await detachDroppedChat(plan.detach[0], { parentId: null, groupId, groupName, restore: plan.restore.length === 1 }, before), plan.detach);
  if (total === 1 && plan.restore.length === 1) return finish(await restoreDroppedChats(plan.restore, groupId, before), plan.restore);
  const answer = await confirmChatsToGroup({ count: total, restore: plan.restore.length, detach: plan.detach.length, groupName, skipped: note });
  if (!answer) return false;
  const refused = before ? await before() : NONE;
  if (refused === null) return false;
  const rest = leaveOut(plan, refused, knownParentOf);
  const restoring = new Set(rest.restore);
  const detaching = new Set(rest.detach);
  const chats = [...new Set([...rest.restore, ...rest.detach, ...rest.move])];
  // 戻す・親から外すのは、グループに入れるのと 1 回で頼む（断られたら、どちらも変わらない）
  const sent = await eachChat(chats.length === 1 ? chats[0] : chats, "移動できませんでした", async (chat) => {
    if (detaching.has(chat)) return detachChildNow(chat, { parentId: null, groupId, restore: restoring.has(chat) });
    return restoring.has(chat) ? chatsApi.archiveChat(chat.id, false, groupWith(chat, groupId)) : chatsApi.setChatGroup(chat.id, groupId);
  });
  return finish(total === 0 || sent.length > 0, sent, answer.asked);
}

/** 除いたもの（「作業中の 1 件は移しません」）を、移したあとに知らせる */
const tellSkipped = (note: string) => showToast(`${note}でした`);

/**
 * 選んだチャット（どれも同じプロジェクト）を、まとめてグループ（null = グループから外す）へ移す（下の欄の「移動」と、選んだ行の右クリック）。
 * 扱いは、ドラッグで落としたときと同じ（planGroupDrop → dropChatsToGroup。アーカイブ済みは戻さず、グループだけ移す）。除いたもの（作業中で親から外せない子チャット）は、
 * 運んでいる間のカーソルの横の知らせがないので、移したあとに知らせる。やめた・1 件も移せなかったら false（失敗は知らせる）。
 * onSettled は済んだもの（settledOf）を受ける（選んだものから外す。除いたもの・断られたものは、移っていないので渡さない）
 */
export async function moveChatsToGroup(
  chats: readonly Chat[],
  groupId: number | null,
  groups: readonly ChatGroup[],
  { onSettled }: { onSettled?: (done: readonly Chat[]) => void } = {},
): Promise<boolean> {
  const projectId = chats[0].project_id;
  const v = planGroupDrop(chats, { projectId, groupId, handles: { archived: false, foreign: false, child: true } }, chatDropLookup);
  if (v.kind === "blocked") void alert(GROUP_REFUSED, v.reason);
  if (v.kind !== "ok") return false;
  // 移すことになるもの（先祖と一緒に選んだもの・もうそのグループにあるもののほか。除いたものも入る）
  const asked = topmostChats(chats, knownParentOf).filter((c) => c.parent_chat_id !== null || c.group_id !== groupId);
  const onSent = (sent: readonly Chat[]) => onSettled?.(settledOf(chats, asked, sent, knownParentOf));
  const moved = await okOrReport("グループを移せませんでした", () => dropChatsToGroup(v.plan, { projectId, groupId, groups, note: v.note, onSent }));
  if (moved && v.note) tellSkipped(v.note);
  return moved;
}

/** ドラッグで落とした子チャット 1 件を、確かめてから親から外す（detachChild）。やめた・外せなかったら false */
const detachDroppedChat = (...args: Parameters<typeof detachChild>): Promise<boolean> => okOrReport("親から外せませんでした", async () => (await detachChild(...args)) !== null);
