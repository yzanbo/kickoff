import { openWaitsOf, waitsLabel } from "@shared/chat/chatWaits";
import type { Chat } from "@shared/chat/types";

/**
 * タブに乗せたときの説明に、完了待ちを 1 行足す。名前が細りすぎるタブでは砂時計を外すので、外したものを説明で読めるようにする。
 * 相手の名前と理由は足さない（後ろに「ダブルクリックで名前を変更」が続き、理由の一部に見えるため。見出しのチップで読む）
 */
export function withWaitsHint(hint: string, chat: Pick<Chat, "task"> | undefined): string {
  const label = chat?.task ? waitsLabel(openWaitsOf(chat.task)) : "";
  return label ? `${hint}\n${label}` : hint;
}
