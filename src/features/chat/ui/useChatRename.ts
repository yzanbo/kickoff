import { useState } from "react";
import type { Chat } from "@shared/chat/types";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { reportFailure } from "@/foundation/ui/kit/ask";

/** 名前の入力欄（InlineName）に渡す決定・取り消し */
export interface ChatTitleEditor {
  onSubmit: (title: string) => void;
  onCancel: () => void;
}

/**
 * 名前の入力欄の決定・取り消し（close: 入力欄を閉じる。決めたときは閉じてから名前を変える）。どのチャットの名前を変えているかを
 * hook の外で持つとき（サイドバーの行は、変えている行をサイドバーの店で持つ）に使う。失敗はお知らせのダイアログで知らせる
 */
export function chatTitleEditor(chat: Chat, close: () => void): ChatTitleEditor {
  return {
    onSubmit: (title) => {
      close();
      void chatsApi.renameChat(chat.id, title).catch(reportFailure("名前を変更できませんでした"));
    },
    onCancel: close,
  };
}

/** チャットの名前をその場で変える（右クリックメニューの「名前を変更」から。名前を聞くダイアログは出さない） */
export function useChatRename() {
  const [renamingId, setRenamingId] = useState<number | null>(null);
  return {
    start: (chat: Chat) => setRenamingId(chat.id),
    /** そのチャットの名前を変えている途中なら、名前の入力欄（InlineName）に渡す決定・取り消し */
    editorFor: (chat: Chat): ChatTitleEditor | undefined => (renamingId === chat.id ? chatTitleEditor(chat, () => setRenamingId(null)) : undefined),
  };
}
