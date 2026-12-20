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

/**
 * 行ごとに変える ChatRow の props（チップ・子チャットの開閉・並べ替え・プロジェクトの印）と、行の置き場 place
 * （同じチャットが何か所にも出るとき（要対応とグループ・ほかの親の下など）に行を分ける名前。子の行は親の行の置き場に親の ID を足した道筋で、
 * 同じ置き場に同じチャットは 1 つしかない。名前の変更の入力欄・メニューの印を押した方の行にだけ出す。省けば一覧）
 */
type RowExtras = Pick<ComponentProps<typeof ChatRow>, "after" | "reorder" | "hide" | "childMark" | "project"> & { place?: string };

/** place を省いた行の置き場 */
const LIST_PLACE = "list";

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
  // 名前を変えている行・メニューを開いた行の置き場（同じチャットのほかの置き場の行にも入力欄を出すと、後の欄がピントを取って両方すぐ閉じるため）
  const [renamePlace, setRenamePlace] = useState(LIST_PLACE);
  const [menuPlace, setMenuPlace] = useState(LIST_PLACE);
  const startRename = (chat: Chat, place: string) => {
    setRenamePlace(place);
    rename.start(chat);
  };
  const renderRow = (chat: Chat, { place = LIST_PLACE, ...extras }: RowExtras = {}) => (
    <ChatRow
      key={chat.id}
      chat={chat}
      state={stateOf(chat)}
      active={(route.name === "chat" && route.chatId === chat.id) || shownChildren.has(chat.id)}
      menuOpen={rowMenu.menu?.value.id === chat.id && menuPlace === place}
      onMenu={(at) => {
        setMenuPlace(place);
        rowMenu.openAt(at, chat);
      }}
      onCloseMenu={rowMenu.close}
      onRename={() => startRename(chat, place)}
      rename={renamePlace === place ? rename.editorFor(chat) : undefined}
      onOpen={chat.parent_chat_id !== null ? () => openChat(chat) : undefined}
      {...extras}
    />
  );
  const menuElement = rowMenu.menu && (
    <ChatMenu
      at={rowMenu.menu.at}
      place="sidebar"
      chat={rowMenu.menu.value}
      onOpenPanel={(chat) => openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id })}
      onRename={(chat) => startRename(chat, menuPlace)}
      onClose={rowMenu.close}
      onError={(m) => void alert("操作できませんでした", m)}
      ignore=".chat-row-more"
    />
  );
  return { renderRow, menuElement };
}
