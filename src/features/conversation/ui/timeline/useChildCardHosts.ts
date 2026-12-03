import type { ChatEvent } from "@shared/chat/chatEvent";
import { useChildChats } from "@/features/chat/ui";
import { anchoredSlotsOf, useTrashedChildren, type ChildCardSlot } from "@/features/childChats/ui";
import type { TimelineItem } from "@/features/conversation/ui/timelineItems";
import { childCardHostsOf } from "./childCardHosts";

const NO_CHATS: readonly never[] = Object.freeze([]);

/**
 * チャットの流れの、行のキー → その下に出す子チャットのチップ。直接の子チャット（アーカイブしたものも）・ゴミ箱にある子・外した子のお知らせ
 * （流れの記録の child_moved）を、聞いた記録の区切りの行に割り当てる（childCardHostsOf）。
 * hasEarlier: 流れに出す記録より前に、読んでいない記録があるか（あれば、先頭に出すチップ・読んでいない記録から聞いたチップは出さない）
 */
export function useChildCardHosts(chatId: number, items: readonly TimelineItem[], events: readonly ChatEvent[], hasEarlier: boolean): ReadonlyMap<string, ChildCardSlot[]> {
  const children = useChildChats({ archived: true }).get(chatId) ?? NO_CHATS;
  const trashed = useTrashedChildren(chatId);
  return childCardHostsOf(items, anchoredSlotsOf(children, trashed, events), { hasEarlier });
}
