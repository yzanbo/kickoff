import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { chatDropLookup, planProjectMove, useChatDropTargets } from "@/features/chatList/ui";
import { moveDroppedChatToProject } from "@/features/chat/ui";

/**
 * サイドバーのプロジェクトを、ほかのプロジェクトのチャットの落とし先にする（縦並びのプロジェクトのまとまり・スライドの丸・共通の枠。key はプロジェクトの ID）。
 * 落とすと、確かめてからそのプロジェクトへ移す（confirmMoveChatToProject。右クリックの「プロジェクトを変更」と同じ確かめ。選んでいた複数ならまとめて 1 回）。
 * 共通とプロジェクトの間も両方向に移せる（共通へ移すと作業フォルダで動き、ワークツリー・グループは外れる）。
 * 同じプロジェクトのチャットは受けない（中のグループ・アーカイブ済みなどの落とし先に任せる）。作業中（子孫も）のもの・親を選ばずに運んだ子チャットは移さず、
 * 全部がそうなら落とせない（planProjectMove。blockedAt に理由）。違うプロジェクトのチャットが混ざっていたら落とせない
 */
export function useProjectChatDrops(projectOf: (id: number) => Project | undefined) {
  return useChatDropTargets<number, Chat[]>(
    (chats, projectId) => planProjectMove(chats, projectId, chatDropLookup),
    (chats, projectId) => {
      const project = projectOf(projectId);
      if (project) moveDroppedChatToProject(chats.length === 1 ? chats[0] : chats, project);
    },
  );
}
