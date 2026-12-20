import { useState, type ComponentProps } from "react";
import type { Chat } from "@shared/chat/types";
import { alert } from "@/foundation/ui/kit/ask";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { useRoute } from "@/foundation/ui/navigation/router";
import { openChat, useChatRename, useChatStates } from "@/features/chat/ui";
import { useVisibleChildChats } from "@/features/chatPanel/ui";
import { ChatMenu } from "@/features/chatList/ui";
import { ChatRow } from "./ChatRow";
import type { RowKey } from "./rowKeyModel";
import type { RowEntry } from "./rowTableModel";

/** 行ごとに変える ChatRow の props のうち、行の表にないもの（子チャットの開閉・並べ替え） */
type RowExtras = Pick<ComponentProps<typeof ChatRow>, "after" | "reorder">;

/**
 * サイドバーのチャットの行の配線（プロジェクトの一覧と要対応で共通）: 開いている行（URL と、右の欄で見えている子チャット）・状態・
 * 右クリックと「…」のメニュー（ChatMenu）・名前をその場で変える。子チャットは設定の開き方（右の欄 / 別ウィンドウ）で開く。
 * menuElement は一覧の要素の中に描く
 */
export function useChatRowRenderer() {
  const route = useRoute();
  // 右の欄で見えている子チャットも、開いている行にする（タブと同じく、どれを開いているか分かるように）
  const shownChildren = useVisibleChildChats();
  const { stateOf } = useChatStates();
  const rowMenu = useContextMenu<Chat>();
  const rename = useChatRename((m) => void alert("名前を変更できませんでした", m));
  // 名前を変えている行・メニューを開いた行のキー（同じチャットが何か所にも出るので（要対応とグループ・ほかの親の下など）、押した行にだけ出す。
  // ほかの行にも入力欄を出すと、後の欄がピントを取って両方すぐ閉じるため）
  const [renameKey, setRenameKey] = useState<RowKey | null>(null);
  const [menuKey, setMenuKey] = useState<RowKey | null>(null);
  const startRename = (chat: Chat, key: RowKey | null) => {
    setRenameKey(key);
    rename.start(chat);
  };
  const renderRow = (row: RowEntry, extras: RowExtras = {}) => {
    const { chat } = row;
    return (
      <ChatRow
        key={row.key}
        row={row}
        state={stateOf(chat)}
        active={(route.name === "chat" && route.chatId === chat.id) || shownChildren.has(chat.id)}
        menuOpen={rowMenu.menu?.value.id === chat.id && menuKey === row.key}
        onMenu={(at) => {
          setMenuKey(row.key);
          rowMenu.openAt(at, chat);
        }}
        onCloseMenu={rowMenu.close}
        onRename={() => startRename(chat, row.key)}
        rename={renameKey === row.key ? rename.editorFor(chat) : undefined}
        onOpen={chat.parent_chat_id !== null ? () => openChat(chat) : undefined}
        {...extras}
      />
    );
  };
  const menuElement = rowMenu.menu && (
    <ChatMenu
      at={rowMenu.menu.at}
      place="sidebar"
      chat={rowMenu.menu.value}
      onOpenPanel={(chat) => openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id })}
      onRename={(chat) => startRename(chat, menuKey)}
      onClose={rowMenu.close}
      onError={(m) => void alert("操作できませんでした", m)}
      ignore=".chat-row-more"
    />
  );
  return { renderRow, menuElement };
}
