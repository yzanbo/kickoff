import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { BulkSeenItem } from "@/features/chat/ui";

/**
 * ボードの列・リストのまとまりの見出し（chip は印・名前・件数を入れた列の色のバッジ。状態の列は chatList の BucketChip、
 * タスクの状態の列は chat の TaskPhaseTone、下書きは ToneChip）。action は右端に置くもの。
 * chats は見出しの下に並ぶチャットで、渡すと右クリックで「◯ 件を既読にする」を出す（グループの列・レーン・サイドバーの見出しと同じ）
 */
export function ColumnHead({ chip, action, chats }: { chip: ReactNode; action?: ReactNode; chats?: readonly Chat[] }) {
  const menu = useContextMenu();
  return (
    <>
      <header className="column-head" onContextMenu={chats && ((e) => menu.open(e))}>
        {chip}
        {action && <span className="spacer" />}
        {action}
      </header>
      {chats && menu.menu && (
        <PopupMenu at={menu.menu.at} label="まとまりの操作" onClose={menu.close}>
          <BulkSeenItem chats={chats} />
        </PopupMenu>
      )}
    </>
  );
}
