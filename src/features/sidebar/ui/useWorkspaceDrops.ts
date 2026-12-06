import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { confirmArchiveChats, chatsApi, eachChat } from "@/features/chat/ui";
import { chatDropLookup, planArchiveDrop, planRestoreDrop, restoreDroppedChats, useChatDropTarget, type ArchivePlan } from "@/features/chatList/ui";
import { useProjectChatDrops } from "./projectChatDrop";

/**
 * ドラッグで落としたチャットをアーカイブする（planArchiveDrop の結果。確かめてから。confirmArchiveChats は 1 件なら名前を出し、複数なら 1 回にまとめる）。
 * groupId を渡すと、regroup のものをそのグループへも移す（グループの中の「アーカイブ済み」へ、ほかのグループのチャットを落としたとき。null = グループから外す）。
 * アーカイブするものがなければ（もうアーカイブ済み）、移すだけ
 */
async function archiveDroppedChats({ archive, regroup }: ArchivePlan<Chat>, groupId?: number | null) {
  try {
    if (archive.length > 0 && !(await confirmArchiveChats(archive.length === 1 ? archive[0] : archive))) return;
    if (groupId !== undefined && regroup.length > 0) await eachChat(regroup.length === 1 ? regroup[0] : regroup, "移動", (c) => chatsApi.setChatGroup(c.id, groupId));
  } catch (e) {
    reportFailure("アーカイブできませんでした")(e);
  }
}

/**
 * サイドバーのプロジェクトの、まとまりの外の落とし先（運んだチャットは選んでいた複数も。扱いは chatList の dropPlan.ts）:
 * - archiveDrop: いちばん下の「アーカイブ済み」（・その代わりの「アーカイブ済みへ」）へ落とすとアーカイブ（アーカイブしていないチャットだけ。作業中は除く）
 * - restoreDrop: 見出しの下の一覧（グループの見出しを出していないとき）へアーカイブ済みのチャットを落とすと戻す（どちらも確かめてから）
 * - projectDrop: ほかのプロジェクトのチャットを、このプロジェクトのまとまり（見出しのカード・一覧のどこでも）へ落とすと、確かめてから移す
 *   （グループ・No Group へ落とせば、そのグループにも入れる。useGroupSections）
 * ほかのプロジェクトのチャットは、アーカイブ・戻す所では受けず、外側のプロジェクトのまとまりへ渡す
 */
export function useWorkspaceDrops(project: Project) {
  const archiveDrop = useChatDropTarget(
    (chats) => planArchiveDrop(chats, { projectId: project.id }, chatDropLookup),
    (plan) => void archiveDroppedChats(plan),
  );
  const restoreDrop = useChatDropTarget(
    (chats) => planRestoreDrop(chats, project.id),
    (chats) => void restoreDroppedChats(chats),
  );
  const projectDrop = useProjectChatDrops(() => project);
  return { archiveDrop, restoreDrop, projectDrop };
}

/**
 * まとまり（グループ・No Group・作業場所）のいちばん下の「アーカイブ済み」の落とし先: アーカイブしていないチャットを落とすと、確かめてから
 * アーカイブする（groupId があればそのグループへも移す。ほかのグループのアーカイブ済みは移すだけ）
 */
export function useBucketArchiveDrop(projectId: number, groupId: number | null | undefined) {
  return useChatDropTarget(
    (chats) => planArchiveDrop(chats, { projectId, groupId }, chatDropLookup),
    (plan) => void archiveDroppedChats(plan, groupId),
  );
}
