import { CHAT_EXPIRY_DAYS } from "@shared/chat/expiry";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { openChatById } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { pathNaming } from "@/foundation/ui/pathNames";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { keepChat, trashWaiting } from "./expiryActions";
import { childrenText, daysText, isWaiting, placeText } from "./expiryModel";

/** 一緒に消えるチャットの 1 組（いちばん上のチャットの名前・場所・残りの日数と、残す・削除するボタン。名前を押すとそのチャットを開く） */
export function ExpiryRow({ item, hasDraft }: { item: ChatExpiryItem; hasDraft: boolean }) {
  const { projectsById } = useProjects();
  const { busy, run } = useAction();
  const children = childrenText(item);
  return (
    <li className="expiry-row">
      <div className="expiry-row-main">
        <div className="expiry-row-title">
          <button type="button" className="link-button hover-bg expiry-row-name" title={item.title} onClick={() => void openChatById(item.project_id, item.chat_id)}>
            {item.title}
          </button>
          {item.failed && <ToneChip state="failed" dot label="失敗" />}
          {item.unread && <ToneChip state="unread" dot label="未読" />}
          {hasDraft && <ToneChip state="draft" dot label="書きかけあり" />}
        </div>
        <div className="expiry-row-meta muted small">
          <span className="expiry-row-days">{daysText(item)}</span>
          <span>{placeText(item, projectsById.get(item.project_id), pathNaming)}</span>
          {children && <span>{children}</span>}
        </div>
      </div>
      <button type="button" className="btn" data-size="sm" disabled={busy !== null} onClick={() => void run("keep", () => keepChat(item))}>
        あと {CHAT_EXPIRY_DAYS} 日残す
      </button>
      {isWaiting(item) && (
        <button type="button" className="btn" data-size="sm" disabled={busy !== null} onClick={() => void run("trash", () => trashWaiting([item]))}>
          削除する
        </button>
      )}
    </li>
  );
}
