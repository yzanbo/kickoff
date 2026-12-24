// 新しいチャットを始める行き先（open({ kind: "newChat" })）と、チャットを別ウィンドウで開く行き先（open({ kind: "chatWindow" })。下の機能の ⌘K の行も、これで開く）
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { navigate } from "@/foundation/ui/navigation/router";
import { chatsPanel, knownChat, openChat } from "@/features/chat/ui";
import type { DraftTask } from "@/features/composer/ui";
import { chatKey, chatTab } from "@/features/panel/ui";
import { chatTabLabel } from "./chatTabModel";
import { openSeededChat } from "./openSeededChat";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** 新しいチャット（プロジェクトのボードへ移り、右側のパネルで始める。groupId・worktree は始めるグループ・作業場所、task は送ったらつなぐタスク） */
    newChat: { projectId: number; groupId?: number | null; worktree?: string | null; task?: DraftTask | null };
    /**
     * チャットを別ウィンドウで開く（⌘K の ⌘Enter。もう開いていれば前に出す）: 子チャットは子チャットの別ウィンドウ、ノートのチャットはそのノートの別ウィンドウ、
     * ほかはタブの列のあるチャットの別ウィンドウ（パネルのタブの右クリックの「別ウィンドウで開く」と同じウィンドウ）
     */
    chatWindow: { projectId: number; chatId: number };
  }
}

export const newChatTarget: OpenTargetHandler<"newChat"> = {
  kind: "newChat",
  open({ projectId, groupId, worktree, task }, { replace }) {
    // 新しいチャットの URL はつなぐタスクを持たないので、タスクの「＋」と同じく、つなぐタスクを入れた下書きを開く
    if (task) openSeededChat(projectId, worktree ? { kind: "existing", path: worktree } : { kind: "main" }, { text: "", group: groupId, task });
    else navigate({ name: "newChat", projectId, ...(groupId ? { group: groupId } : {}), ...(worktree ? { worktree } : {}) }, { replace });
    return true;
  },
};

export const chatWindowTarget: OpenTargetHandler<"chatWindow"> = {
  kind: "chatWindow",
  open({ projectId, chatId }) {
    // 別ウィンドウを開けない（ブラウザで開いた画面）なら、ふつうに開く
    if (!canPopout()) return openTarget({ kind: "chat", projectId, chatId });
    const chat = knownChat(chatId);
    if (chat && chat.parent_chat_id !== null) {
      openChat(chat, "window");
      return true;
    }
    if (chat?.note_path) return openTarget({ kind: "note", projectId, path: chat.note_path, place: "window" });
    // チャットのパネルのタブを移したときと同じ行き先（同じチャットのウィンドウがあれば前に出る。開いたウィンドウが知らせ、本体のパネルはそのタブを出さない）
    const tab = chatTab({ id: chatId, project_id: projectId, ...(chat ? { title: chat.title } : {}) });
    void openPopout({ kind: "chats", panel: chatsPanel(projectId), key: chatKey(chatId), chatId, projectId }, `${chatTabLabel(tab, chat)} — チャット`);
    return true;
  },
};
