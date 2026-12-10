import { useEffect, type ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useProgressiveRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { ProgressiveSpacer } from "@/foundation/ui/kit/ProgressiveRows";
import { preloadChatMenuActions } from "./menu/chatMenuActions";

/**
 * サイドバーのチャットの行の一覧（`ul.chat-rows`）。プロジェクトの一覧を開いた直後は、配られた上限（hooks/useProgressiveRows.ts）の数だけ
 * 頭から描き、残りの場所は空の箱で取る（最初の描画のあとにすべて描く）。行の右クリックに上の機能が足す項目の部品も、ここで先に読む
 */
export function ChatRowList({ chats, renderRow, className }: { chats: readonly Chat[]; renderRow: (chat: Chat) => ReactNode; className?: string }) {
  const { shown, omitted } = useProgressiveRows(chats);
  useEffect(() => preloadChatMenuActions(), []);
  return (
    <ul className={cx("chat-rows", className)}>
      {shown.map(renderRow)}
      <ProgressiveSpacer omitted={omitted} as="li" />
    </ul>
  );
}
