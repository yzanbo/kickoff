import type { Chat } from "@shared/chat/types";
import { CHAT_TITLE_MAX } from "@shared/chat/types";
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { ChatTitleEditor } from "./useChatRename";
import { InlineName } from "@/foundation/ui/kit/InlineName";

/**
 * チャットの名前をその場で変える入力欄（カード・リストの行・サイドバーの行で共通）。タスクのチャットは番号を欄の前に固定で出し、
 * 欄では名前だけを直す（番号は表示のときに付けるもので、名前には保存しない）
 */
export function ChatTitleInput({ chat, editor, className }: { chat: Chat; editor: ChatTitleEditor; className?: string }) {
  const prefix = chat.task ? formatTaskNumber(chat.task.number) : undefined;
  return <InlineName initial={chat.title} maxLength={CHAT_TITLE_MAX} prefix={prefix} className={className} onSubmit={editor.onSubmit} onCancel={editor.onCancel} />;
}
