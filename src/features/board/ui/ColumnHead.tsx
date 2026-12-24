import type { MouseEvent, ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { BulkSeenItem } from "@/features/chat/ui";

/**
 * 見出しの右クリックの「◯ 件を既読にする」（グループの列・レーン・サイドバーの見出しと同じ項目）。
 * chats は見出しの下に並ぶチャットで、渡さなければ何も出さない
 */
function useSeenMenu(chats: readonly Chat[] | undefined) {
  const menu = useContextMenu();
  if (!chats) return null;
  return {
    onContextMenu: (e: MouseEvent) => menu.open(e),
    popup: menu.menu && (
      <PopupMenu at={menu.menu.at} label="まとまりの操作" onClose={menu.close}>
        <BulkSeenItem chats={chats} />
      </PopupMenu>
    ),
  };
}

/**
 * ボードの列・リストのまとまりの見出し（chip は印・名前・件数を入れた列の色のバッジ。状態の列は chatList の BucketChip、
 * タスクの状態の列は chat の TaskPhaseTone、下書きは ToneChip）。action は右端に置くもの。
 * chats は見出しの下に並ぶチャットで、渡すと右クリックで「◯ 件を既読にする」を出す
 */
export function ColumnHead({ chip, action, chats }: { chip: ReactNode; action?: ReactNode; chats?: readonly Chat[] }) {
  const seen = useSeenMenu(chats);
  return (
    <>
      <header className="column-head" onContextMenu={seen?.onContextMenu}>
        {chip}
        {action && <span className="spacer" />}
        {action}
      </header>
      {seen?.popup}
    </>
  );
}

/** グループの列の中を状態で分けた小見出し（chip は状態のバッジ、chats は下に並ぶチャット。右クリックの項目は列の見出しと同じ） */
export function StatePartHead({ chip, chats }: { chip: ReactNode; chats: readonly Chat[] }) {
  const seen = useSeenMenu(chats);
  return (
    <>
      <div className="group-state-head" onContextMenu={seen?.onContextMenu}>
        {chip}
      </div>
      {seen?.popup}
    </>
  );
}
