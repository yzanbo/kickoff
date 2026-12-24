import "./BoardShell.css";
import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import type { useCardMenu } from "./useBoardCards";
import type { useChatRename } from "@/features/chat/ui";
import { ChatMenu, DropReceiverScope, useDropReceiver } from "@/features/chatList/ui";
import { BOARD_DROP_RULES } from "./boardDrops";

/**
 * ボードの共通の外枠: 保存したビューのタブ → 見出し → 一覧を読み込めなかった理由 → ボードの中身 → カードの右クリックメニュー。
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
  after,
  children,
}: {
  className?: string;
  /** ボードの操作の行の上に置く、保存したビューのタブ（SavedViewTabs。カンバンだけ） */
  views?: ReactNode;
  /** BoardHeader */
  header: ReactNode;
  /** 一覧を読み込めなかった理由（操作の失敗はお知らせで出す。文で出すと、次の操作ができても・プロジェクトを移っても残る） */
  error?: string;
  menu: ReturnType<typeof useCardMenu>;
  /** メニューの「開く」 */
  onOpenChat: (chat: Chat) => void;
  rename: ReturnType<typeof useChatRename>;
  after?: ReactNode;
  children: ReactNode;
}) {
  // チャット・下書きを落とす所（グループの列・レーン、タスクのレーン）は、中身の根の受け手がボードの判断の表で決める（落とし先は登録して印を読むだけ）
  const drops = useDropReceiver(BOARD_DROP_RULES);
  return (
    <div className={cx("board", className)}>
      {views}
      {header}
      <ErrorText message={error} className="board-error" />
      <div className="board-body">
        <div className="board-main" {...drops.rootProps}>
          <DropReceiverScope value={drops.owner}>{children}</DropReceiverScope>
        </div>
      </div>
      {after}
      {menu.menu && <ChatMenu at={menu.menu.at} place="board" chat={menu.menu.value} onOpenPanel={onOpenChat} onRename={rename.start} onClose={menu.close} />}
    </div>
  );
}
