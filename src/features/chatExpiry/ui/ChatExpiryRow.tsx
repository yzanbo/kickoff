import "./ChatExpiryRow.css";
import { ClockFading } from "lucide-react";
import { CHAT_EXPIRY_LABEL } from "@shared/chat/expiry";
import { cx } from "@/foundation/ui/lib/cx";
import { href, useRoute } from "@/foundation/ui/navigation/router";
import { useChatExpiry } from "./api";
import { EXPIRY_VIEW_ID } from "./expiryView";
import { useExpirySeen } from "./useExpirySeen";

/** 左のサイドバーの行を出すか（1 件以上あるときだけ） */
export const useHasChatExpiry = (): boolean => (useChatExpiry().data?.length ?? 0) > 0;

/** 左のサイドバーの上の行「もうすぐ消えるチャット」（件数つき。気づかないまま消えないよう、隠す設定は置かない）。open = サイドバーが開いているか */
export function ChatExpiryRow({ open }: { open: boolean }) {
  const items = useChatExpiry().data ?? [];
  const route = useRoute();
  useExpirySeen(items, open);
  if (items.length === 0) return null;
  return (
    <a className={cx("nav-row", route.name === "allView" && route.id === EXPIRY_VIEW_ID && "active")} href={href({ name: "allView", id: EXPIRY_VIEW_ID })}>
      <ClockFading size={15} aria-hidden /> {CHAT_EXPIRY_LABEL}
      <span className="chat-expiry-count" aria-label={`${items.length} 件`}>
        {items.length}
      </span>
    </a>
  );
}
