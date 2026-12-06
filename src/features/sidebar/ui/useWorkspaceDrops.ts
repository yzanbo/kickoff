import type { Project } from "@shared/projects/types";
import { archiveDroppedChats, chatDropLookup, planArchiveDrop, planRestoreDrop, restoreDroppedChats, useChatDropTarget } from "@/features/chatList/ui";
import { useProjectChatDrops } from "./projectChatDrop";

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
