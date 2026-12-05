// AI を切り替えた区切りのセレクター
import { providerAtEvent, providerBoundaries } from "@shared/providerSwitch/providerSwitch";
import type { ProviderId } from "@shared/settings/types";
import { defineChatSelector, memoLast } from "@/features/chat/ui";

/** AI を切り替えた区切り（と、いまの AI） */
const providerTimeline = defineChatSelector(["detail", "log"], () => {
  const bounds = memoLast(providerBoundaries);
  const timeline = memoLast((b: ReturnType<typeof providerBoundaries>, current: ProviderId | null) => ({ bounds: b, current }));
  return (src, chatId) => timeline(bounds(src.log(chatId).digest), src.detail(chatId).chat?.provider ?? null);
});

/** その発言を返した AI（途中で AI を替える前の返答も元の担当で表示する） */
export const useProviderAtEvent = (chatId: number, eventId: number): ProviderId | null =>
  providerTimeline.useWith(chatId, (t) => (t.current ? providerAtEvent(t.bounds, eventId, t.current) : null));
