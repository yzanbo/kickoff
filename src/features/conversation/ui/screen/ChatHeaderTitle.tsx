import "./ChatHeaderTitle.css";
import type { Chat } from "@shared/chat/types";
import { useCommandHandler } from "@/foundation/ui/commands";
import { chatRenameRequests, chatTitle, ChatTaskChips, ChatTitleInput, useChatRename } from "@/features/chat/ui";

/**
 * チャットの見出しの行の名前（子チャットの系譜の行の名前と同じ見せ方。ダブルクリックでその場で名前を変える）。タスクにつながっていれば、名前の前後に番号と状態・完了待ちのチップ
 * （押すとツールパネルのタスクでそのタスクを開く。名前を変えている間は番号を欄の前に出す）。
 * 子チャットは系譜の行（LineageRow）に名前があるので、親のないチャットだけに出す（呼ぶ側で決める）。
 * 名前を変更するキー（chat.rename。既定はない）で、いま見ているチャットがこのチャットなら、ダブルクリックと同じに変え始める
 */
export function ChatHeaderTitle({ chat }: { chat: Chat }) {
  const rename = useChatRename();
  useCommandHandler(chatRenameRequests, (id) => (id === chat.id ? rename.start(chat) : false));
  const editor = rename.editorFor(chat);
  const title = chatTitle(chat.title);
  if (editor) {
    return (
      <span className="chat-header-title editing">
        <ChatTitleInput chat={chat} editor={editor} className="chat-header-title-input" />
      </span>
    );
  }
  return (
    <ChatTaskChips chat={chat}>
      <span className="chat-header-title" data-tip={`${title}（ダブルクリックで名前を変更）`} onDoubleClick={() => rename.start(chat)}>
        {title}
      </span>
    </ChatTaskChips>
  );
}
