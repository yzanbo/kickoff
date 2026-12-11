import "./BoardShell.css";
import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import type { useCardMenu } from "./useBoardCards";
import type { useChatRename } from "@/features/chat/ui";
import { ChatMenu } from "@/features/chatList/ui";

/**
 * ボードの共通の外枠: 保存したビューのタブ → 見出し → 失敗の文 → ボードの中身 → カードの右クリックメニュー。
 * children はボードの中身（board-main の中）。after はほかのメニューなど、いちばん後ろに描くもの
 */
export function BoardShell({
  className,
  views,
  header,
  error,
  menu,
  onOpenChat,
  rename,
  onError,
  after,
  children,
}: {
  className?: string;
  /** ボードの操作の行の上に置く、保存したビューのタブ（SavedViewTabs。カンバンだけ） */
  views?: ReactNode;
  /** BoardHeader */
  header: ReactNode;
  error?: string;
  menu: ReturnType<typeof useCardMenu>;
  /** メニューの「開く」 */
  onOpenChat: (chat: Chat) => void;
  rename: ReturnType<typeof useChatRename>;
  onError: (message: string) => void;
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={cx("board", className)}>
      {views}
      {header}
      <ErrorText message={error} className="board-error" />
      <div className="board-body">
        <div className="board-main">{children}</div>
      </div>
      {after}
      {menu.menu && <ChatMenu at={menu.menu.at} place="board" chat={menu.menu.value} onOpenPanel={onOpenChat} onRename={rename.start} onClose={menu.close} onError={onError} />}
    </div>
  );
}
