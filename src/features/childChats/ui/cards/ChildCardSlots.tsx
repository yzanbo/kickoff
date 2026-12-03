import "./ChildCardSlots.css";
import { Trash2, Unlink } from "lucide-react";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { TrashedChildCard } from "@shared/childChats/cards";
import { splitCards } from "@shared/childChats/cardModel";
import { chatTitle, openChat, openKey, useChatStates, useChildChats, useKnownChat, useTimelineOpen } from "@/features/chat/ui";
import { restoreFromTrash } from "@/features/trash/ui";
import { ChildChatCard } from "./ChildChatCard";
import { slotKey, type ChildCardSlot } from "./slots";

/**
 * 親の流れの 1 つの行の下に出す、子チャットのチップの並び（作った順）: 子チャットのカード・ゴミ箱にある子の 1 行・外した子のお知らせ。
 * 子チャットが多いときは、見てほしい順に選んだ分だけを出し、残りは「ほか n 件」に畳む（押すと全部出す）。
 * hostKey は置き場の行のキー（「ほか n 件」を広げたかを、流れの見え方の店に覚える）
 */
export function ChildCardSlots({ parentId, hostKey, slots }: { parentId: number; hostKey: string; slots: readonly ChildCardSlot[] }) {
  const children = useChildChats({ archived: true }).get(parentId);
  const { stateOf } = useChatStates();
  const [allShown, setAllShown] = useTimelineOpen(parentId, openKey.childCardsMore(hostKey));
  const chats = slots.flatMap((s) => (s.kind === "chat" ? (children?.find((c) => c.id === s.chatId) ?? []) : []));
  const { shown, more } = allShown ? { shown: chats, more: [] } : splitCards(chats, stateOf);
  // 一覧にまだ届いていない・「ほか n 件」に入れた子チャットのチップは出さない
  const visible = slots.flatMap((slot): { slot: ChildCardSlot; chat: Chat | null }[] => {
    if (slot.kind !== "chat") return [{ slot, chat: null }];
    const chat = shown.find((c) => c.id === slot.chatId);
    return chat ? [{ slot, chat }] : [];
  });
  if (visible.length === 0 && more.length === 0) return null;
  return (
    <div className="child-cards">
      {visible.map(({ slot, chat }) => (
        <div key={slotKey(slot)} className="child-cards-item">
          {slot.kind === "trashed" ? <TrashedChildLine card={slot.card} /> : slot.kind === "moved" ? <MovedChildLine event={slot.event} /> : chat && <ChildChatCard chat={chat} parentId={parentId} />}
        </div>
      ))}
      {more.length > 0 && (
        <div className="child-cards-item">
          <button type="button" className="link-button child-cards-more" onClick={() => setAllShown(true)}>
            ほか {more.length} 件の子チャット
          </button>
        </div>
      )}
    </div>
  );
}

/** ゴミ箱にある子チャットの 1 行（ゴミ箱にある間だけ出る。戻すと、元の位置にカードが戻る） */
function TrashedChildLine({ card }: { card: TrashedChildCard }) {
  const title = chatTitle(card.title);
  return (
    <div className="child-card-gone">
      <Trash2 size={12} aria-hidden />
      <span className="child-card-gone-text">子チャット「{title}」を削除しました</span>
      <button type="button" className="link-button" onClick={() => void restoreFromTrash({ id: card.trash_id, label: title })}>
        戻す
      </button>
    </div>
  );
}

/** 親から外した・上の親チャットへ移した子チャットのお知らせの 1 行（そこで何を聞いていたかをたどれるように。押すと、そのチャットを開く） */
function MovedChildLine({ event }: { event: ChatEventOf<"child_moved"> }) {
  const chat = useKnownChat(event.data.chat_id, { fetch: true });
  const title = chatTitle(chat?.title ?? event.data.title);
  return (
    <div className="child-card-gone">
      <Unlink size={12} aria-hidden />
      <span className="child-card-gone-text">{event.data.to_chat_id === null ? `「${title}」を親から外しました` : `「${title}」を上の親チャットに移しました`}</span>
      {chat && (
        <button type="button" className="link-button" onClick={() => openChat(chat)}>
          開く
        </button>
      )}
    </div>
  );
}
