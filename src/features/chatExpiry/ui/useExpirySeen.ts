import { useRef } from "react";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { localDateOf } from "@shared/foundation/localDate";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { chatExpiryApi } from "./api";

/**
 * 左上の行が見えていた日をコアに知らせる（確認なしで消えるチャットの 7 日は、この日だけ進む）。shown = 行が見えているか（サイドバーが開いている）。
 * 手前のウィンドウで操作したときだけ送る（表に出したまま出かけた日を数えないため。行を描いただけでは送らない）
 */
export function useExpirySeen(items: readonly ChatExpiryItem[], shown: boolean): void {
  /** 最後に送った「日付と一覧の中身」（同じ日でも、新しく出た組は送る） */
  const sent = useRef("");
  const tell = () => {
    const ids = items.filter((i) => i.kind === "auto").map((i) => i.chat_id);
    if (!shown || ids.length === 0 || !document.hasFocus()) return;
    const key = `${localDateOf()} ${ids.join(",")}`;
    if (sent.current === key) return;
    sent.current = key;
    // 送れなければ、次の操作でまた送る
    chatExpiryApi("POST /api/chat-expiry/seen", { body: { chat_ids: ids } }).catch(() => {
      if (sent.current === key) sent.current = "";
    });
  };
  // 部品が途中で止めた操作も数える（capture）
  useWindowEvent("focus", tell);
  useWindowEvent("pointerdown", tell, true, true);
  useWindowEvent("keydown", tell, true, true);
}
