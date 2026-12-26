// 画面に出す作業中の様子: コアの ChatLive に、停止を押した直後からの「停止中」だけを足す（押してからコアの知らせが届くまでの間も止めているように見せる）
import type { ChatLive } from "@shared/chat/chatLive";
import { createCell, useCell } from "@/foundation/ui/store";
import { knownChat, useChatDetail } from "@/features/chat/ui";

/**
 * 停止を押したチャットと、押したときの最後に動いた時刻（active_at。同じチャットを何か所で開いていても同じ）。
 * この時刻は作業が始まる・終わるときだけ進むので、変わっていれば押した作業はもう終わっている（送信待ちの次の作業は、status が running のまま始まる）
 */
const pressed = createCell<ReadonlyMap<number, string>>(new Map());

/** 停止を押した（失敗したら on を false にして戻す） */
export function setStopPressed(chatId: number, on: boolean) {
  const activeAt = on ? knownChat(chatId)?.active_at : undefined;
  pressed.set((prev) => {
    if (prev.get(chatId) === activeAt) return prev;
    const next = new Map(prev);
    if (activeAt === undefined) next.delete(chatId);
    else next.set(chatId, activeAt);
    return next;
  });
}

/** 画面に出す作業中の様子（作業中で停止を押していれば、コアの知らせより先に停止中） */
export function useScreenLive(chatId: number): ChatLive {
  const { live, chat } = useChatDetail(chatId);
  const busy = chat?.status === "running";
  const activeAt = chat?.active_at;
  const stopClicked = useCell(pressed, (map) => activeAt !== undefined && map.get(chatId) === activeAt);
  const stopping = busy && (stopClicked || live.stopping);
  return stopping === live.stopping ? live : { ...live, stopping };
}
