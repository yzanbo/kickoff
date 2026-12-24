import type { Project } from "@shared/projects/types";
import { archiveDroppedChats, restoreDroppedChats, useTargetMarks, useTargetProps } from "@/features/chatList/ui";
import { moveDroppedChatToProject } from "@/features/chat/ui";
import type { SidebarDropTypes } from "./sidebarDrops";

/**
 * サイドバーのプロジェクトの、まとまりの外の落とし先（受け手の落とし先。判断は sidebarDrops.ts の表、運んだチャットは選んでいた複数も）:
 * - archiveFoot・archiveRow: いちばん下の「アーカイブ済み」・その代わりの「アーカイブ済みへ」の行へ落とすとアーカイブ（アーカイブしていないチャットだけ。作業中は除く）
 * - restoreDrop: 見出しの下の一覧（グループの見出しを出していないとき）へアーカイブ済みのチャットを落とすと戻す（どちらも確かめてから）
 * - projectDrop: ほかのプロジェクトのチャットを、このプロジェクトのまとまり（見出しのカード・一覧のどこでも）へ落とすと、確かめてから移す
 *   （グループ・No Chat Group へ落とせば、そのグループにも入れる。useGroupSections）
 * 印はこの hook の持ち主（プロジェクトのページ）が描く
 */
export function useWorkspaceDrops(project: Project) {
  const projectId = project.id;
  const targets = useTargetProps<SidebarDropTypes>();
  const markOf = useTargetMarks(targets.uid);
  const archive = (kind: "archiveFoot" | "archiveRow") => ({ props: targets.propsFor(kind, kind, { projectId }, (plan) => void archiveDroppedChats(plan)), mark: markOf(kind) });
  return {
    archiveFoot: archive("archiveFoot"),
    archiveRow: archive("archiveRow"),
    restoreDrop: { props: targets.propsFor("restoreList", "restore", { projectId }, (chats) => void restoreDroppedChats(chats)), mark: markOf("restore") },
    projectDrop: { props: targets.propsFor("projectPage", "project", { projectId }, (chats) => void moveDroppedChatToProject(chats, project)), mark: markOf("project") },
  };
}

/**
 * まとまり（グループ・No Chat Group・作業場所）のいちばん下の「アーカイブ済み」の落とし先: アーカイブしていないチャットを落とすと、確かめてから
 * アーカイブする（groupId があればそのグループへも移す。ほかのグループのアーカイブ済みは移すだけ）。印は枠の部品が描く
 */
export function useBucketArchiveDrop(projectId: number, groupId: number | null | undefined) {
  const targets = useTargetProps<SidebarDropTypes>();
  const mark = useTargetMarks(targets.uid)("archive");
  return { props: targets.propsFor("bucketArchive", "archive", { projectId, groupId }, (plan) => void archiveDroppedChats(plan, groupId)), mark };
}
