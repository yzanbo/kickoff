import type { MouseEvent, ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useWaitsShort } from "@/features/chat/ui";
import { useChatHeaderBadgeColors } from "@/features/conversation/ui/display/ChatDisplayMenu";

/**
 * チャットの見出しの行の枠（チャットの画面と送る前のチャットで同じ形）: 左にバッジ（badges）・名前など（title）、右に道具（tools）と端のもの（end）。
 * 名前と閉じるはタブに出すので、見出しには出さない。右クリックは呼ぶ側の「チャットの画面」のメニュー（useChatDisplayMenu の onBlank）。
 * 行に入らなければ、まず名前の横の完了待ちの文を砂時計だけにする（useWaitsShort）
 */
export function ChatHeaderFrame({
  named = null,
  fitKey,
  badges,
  title,
  tools,
  end,
  onContextMenu,
  children,
}: {
  /** title に名前とタスクのチップを出しているチャット（送る前のチャットと、名前を出さない見出しでは null） */
  named?: Pick<Chat, "title" | "task"> | null;
  /** 出している項目が変わったら測り直すためのキー */
  fitKey?: string;
  badges: ReactNode;
  title?: ReactNode;
  tools: ReactNode;
  end?: ReactNode;
  onContextMenu: (e: MouseEvent) => void;
  /** 行の下に置くもの（浮かせた検索の欄・メニュー） */
  children?: ReactNode;
}) {
  const badgeColors = useChatHeaderBadgeColors();
  const { ref, waitsClass } = useWaitsShort<HTMLDivElement>(named, fitKey);
  return (
    <header className="chat-header" onContextMenu={onContextMenu}>
      <div ref={ref} className={cx("chat-title-row", waitsClass)}>
        <span className={cx("chat-sub muted small", !badgeColors && "plain-badges")}>{badges}</span>
        {title}
        <span className="spacer" />
        <span className="chat-tools">{tools}</span>
        {end}
      </div>
      {children}
    </header>
  );
}
