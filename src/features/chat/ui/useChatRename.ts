import { useState } from "react";
import type { Chat } from "@shared/chat/types";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { alert } from "@/foundation/ui/kit/ask";
import { errorMessage } from "@shared/foundation/errors";

/** 名前を変えられなかったときの既定の知らせ方（お知らせのダイアログ） */
const alertRenameFailure = (message: string) => void alert("名前を変更できませんでした", message);

/** 名前の入力欄（InlineName）に渡す決定・取り消し */
export interface ChatTitleEditor {
  onSubmit: (title: string) => void;
  onCancel: () => void;
}

/**
 * 名前の入力欄の決定・取り消し（close: 入力欄を閉じる。決めたときは閉じてから名前を変える）。どのチャットの名前を変えているかを
 * hook の外で持つとき（サイドバーの行は、変えている行をサイドバーの店で持つ）に使う。onError を省くとお知らせで出す
 */
export function chatTitleEditor(chat: Chat, close: () => void, onError: (message: string) => void = alertRenameFailure): ChatTitleEditor {
  return {
    onSubmit: (title) => {
      close();
      void chatsApi.renameChat(chat.id, title).catch((e: unknown) => onError(errorMessage(e)));
    },
    onCancel: close,
  };
}

/** チャットの名前をその場で変える（右クリックメニューの「名前を変更」から。ダイアログは出さない）。onError を省くとお知らせで出す */
export function useChatRename(onError: (message: string) => void = alertRenameFailure) {
  const [renamingId, setRenamingId] = useState<number | null>(null);
  return {
    start: (chat: Chat) => setRenamingId(chat.id),
    /** そのチャットの名前を変えている途中なら、名前の入力欄（InlineName）に渡す決定・取り消し */
    editorFor: (chat: Chat): ChatTitleEditor | undefined => (renamingId === chat.id ? chatTitleEditor(chat, () => setRenamingId(null), onError) : undefined),
  };
}
