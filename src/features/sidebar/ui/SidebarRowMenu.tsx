import { alert } from "@/foundation/ui/kit/ask";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { useCell } from "@/foundation/ui/store/cell";
import { ChatMenu } from "@/features/chatList/ui";
import { renamingRow, rowMenu } from "./sidebarStores";

/**
 * サイドバーの行のメニュー（右クリック・「…」。サイドバーで 1 つ）。開いた行はサイドバーの店（rowMenu）が持ち、「名前を変更」はその行の名前をその場で変える
 * （同じチャットが何か所にも出るので、メニューを開いた行にだけ入力欄を出す）
 */
export function SidebarRowMenu() {
  const menu = useCell(rowMenu);
  if (!menu) return null;
  return (
    <ChatMenu
      at={menu.at}
      place="sidebar"
      chat={menu.chat}
      onOpenPanel={(chat) => openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id })}
      onRename={() => renamingRow.set(menu.key)}
      onClose={() => rowMenu.set(null)}
      onError={(m) => void alert("操作できませんでした", m)}
      ignore=".chat-row-more"
    />
  );
}
