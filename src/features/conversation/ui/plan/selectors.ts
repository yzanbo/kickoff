// 計画で進められる作業を記録から取り出すセレクター
import { defineChatSelector, memoLast } from "@/features/chat/ui";
import { planReadyOf } from "./planReady";

/** いちばん新しい作業の、計画で進められる終わり方（記録全体から。なければ undefined） */
export const planReady = defineChatSelector(["log"], () => {
  const ready = memoLast(planReadyOf);
  return (src, chatId) => ready(src.log(chatId).digest);
});
