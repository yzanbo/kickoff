// 計画で進められる作業を記録から取り出すセレクター
import type { ChatEvent } from "@shared/chat/chatEvent";
import { defineChatSelector, memoLast } from "@/features/chat/ui";
import { planReadyOf, type PlanReady } from "./planReady";

/** いちばん新しい作業の、計画で進められる終わり方（記録全体から。なければ undefined） */
export const planReady = defineChatSelector(["log"], () => {
  const ready = memoLast((events: ChatEvent[]): PlanReady | undefined => planReadyOf(events));
  return (src, chatId) => ready(src.log(chatId).digest);
});
