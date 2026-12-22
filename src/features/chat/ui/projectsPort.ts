// chat が projects に渡すもの: 登録先 projectChats の実装（プロジェクトの並び・画面・ツールパネル・フォルダの変更が読むチャット）と、
// 新しいプロジェクトを作ったあとにチャットを移す処理（チャットのメニューの「プロジェクトを変更」→「新規プロジェクト」）
import { defineNewProjectAfter, type ProjectChat, type ProjectChats } from "@/features/projects/ui";
import { pinnedIncludedNote } from "@shared/chat/family";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { confirmMoveChatToProject } from "./chatActions";
import { pinnedCountInProject } from "./store/chatFamilies";
import { useKnownChat } from "./store/knownChatHooks";
import { currentChats, knownChat, useChats, useChatsLoaded, useChatsValue } from "./store/knownChats";

declare module "@/features/projects/ui/new/openNewProject" {
  interface NewProjectAfterMap {
    /** そのチャットを作ったプロジェクトへ移す（確かめてから） */
    moveChat: { chatId: number };
  }
}

function useChatsValueOf<T extends string | number>(select: (chats: readonly ProjectChat[]) => T, enabled: boolean): T | undefined {
  return useChatsValue(select, enabled);
}

/** アーカイブしていないチャットの一覧が届いたか（enabled でなければ読まず true） */
function useChatsLoadedOf(enabled: boolean): boolean {
  return useChatsLoaded(enabled) || !enabled;
}

function useLoad(projectId: number) {
  const { loaded, error } = useChats({ projectId });
  return { loaded, error };
}

function useKnown(id: number) {
  return useKnownChat(id);
}

export const chatsForProjects: ProjectChats = {
  useKnownChat: useKnown,
  currentChats: (projectId) => currentChats({ projectId }),
  // プロジェクトごとの削除は、戻すと固定も戻るので「外れます」は添えない
  deleteNote: (projectId) => pinnedIncludedNote(pinnedCountInProject(projectId), false),
  useChatsValue: useChatsValueOf,
  useChatsLoaded: useChatsLoadedOf,
  useLoad,
};

export const moveChatAfterNewProject = defineNewProjectAfter("moveChat", (after, project) => {
  const chat = knownChat(after.chatId);
  if (chat) void confirmMoveChatToProject(chat, project).catch(reportFailure("チャットを移せませんでした"));
});
