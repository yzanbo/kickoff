import "./ActiveChatsButton.css";
import { cx } from "@/foundation/ui/lib/cx";
import { formatBadgeCount } from "@/foundation/ui/lib/format";
import type { WaitingBadge } from "./useAllWaiting";

/** ボタンの右上に重ねる要対応の数（0 なら出さない。回答待ちがあればオレンジ、なければ緑。置く要素は .active-chats-button） */
export function WaitingCountBadge({ waiting }: { waiting: WaitingBadge }) {
  if (waiting.count === 0) return null;
  return (
    <span className={cx("active-chats-badge", waiting.urgent && "urgent")} aria-hidden>
      {formatBadgeCount(waiting.count)}
    </span>
  );
}
