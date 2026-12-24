import type { Project } from "@shared/projects/types";
import { useTargetMarks, useTargetProps } from "@/features/chatList/ui";
import { moveDroppedChatToProject } from "@/features/chat/ui";
import type { SidebarDropTypes } from "./sidebarDrops";

/**
 * スライドの丸を、ほかのプロジェクトのチャットの落とし先にする（受け手の落とし先。key はプロジェクトの ID。判断は sidebarDrops.ts の表の projectDot）。
 * 落とすと、確かめてからそのプロジェクトへ移す（confirmMoveChatToProject。右クリックの「プロジェクトを変更」と同じ確かめ。選んでいた複数ならまとめて 1 回）。
 * 共通とプロジェクトの間も両方向に移せる（共通へ移すと作業フォルダで動き、ワークツリー・グループは外れる）。
 * 同じプロジェクトのチャットは受けない。作業中（子孫も）のもの・親を選ばずに運んだ子チャットは移さず、全部がそうなら落とせない（planProjectMove。
 * markOf が blocked）。違うプロジェクトのチャットが混ざっていたら落とせない。印はこの hook の持ち主（丸の列）が描く
 */
export function useProjectChatDrops(projectOf: (id: number) => Project | undefined) {
  const targets = useTargetProps<SidebarDropTypes>();
  const markOf = useTargetMarks(targets.uid);
  return {
    propsFor: (projectId: number) =>
      targets.propsFor("projectDot", projectId, { projectId }, (chats) => {
        const project = projectOf(projectId);
        if (project) void moveDroppedChatToProject(chats, project);
      }),
    markOf,
  };
}
